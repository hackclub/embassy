import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/org";
import {
  exchangeCodeForToken,
  fetchMe,
  getBaseUrl,
  HackatimeAlreadyLinkedException,
  linkUser,
  logLinkRejection,
  readBoundState,
  stateCookieName,
} from "@/lib/hackatime";
import { rateLimit, RATE_LIMITS, createRateLimitResponse } from "@/lib/rate-limit";

function redirectTo(status: string): NextResponse {
  const res = NextResponse.redirect(new URL(`/me?hackatime=${status}`, getBaseUrl()));
  res.cookies.delete(stateCookieName());
  return res;
}

/** Every refusal is logged and persisted: these statuses are otherwise the
 * only trace of a CSRF'd link attempt or an account-takeover probe. */
async function reject(
  request: NextRequest,
  status: string,
  userId: string,
): Promise<NextResponse> {
  await logLinkRejection({ provider: "hackatime", userId, reason: status, request });
  return redirectTo(status);
}

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(
      new URL("/api/auth/signin?callbackUrl=%2Fme", getBaseUrl())
    );
  }

  const rl = await rateLimit(request, RATE_LIMITS.auth);
  if (!rl.allowed) {
    return createRateLimitResponse(rl, "Too many link attempts — try again in a few minutes.");
  }

  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const state = params.get("state");
  const bound = readBoundState(request.cookies.get(stateCookieName())?.value);

  if (!state || !bound || state !== bound.state) {
    return reject(request, "state_mismatch", user.id);
  }

  // The state cookie outlives the session that created it (it has its own 10
  // minute TTL). On a shared browser, a flow one maker started and abandoned
  // would otherwise resolve against whoever is signed in when the provider
  // redirect lands, binding the first maker's Hackatime to the second's
  // account. The state must belong to *this* session.
  if (bound.userId !== user.id) {
    return reject(request, "state_mismatch", user.id);
  }

  if (params.get("error") || !code) {
    return redirectTo("denied");
  }

  const token = await exchangeCodeForToken(code);
  if (!token) {
    return reject(request, "token_error", user.id);
  }

  const me = await fetchMe(token.access_token);
  if (!me) {
    return reject(request, "token_error", user.id);
  }

  // Only link accounts matching the user's verified email.
  const userEmail = user.email?.toLowerCase().trim();
  const meEmails = me.emails.map((e) => e.toLowerCase().trim());
  if (!userEmail || !meEmails.includes(userEmail)) {
    return reject(request, "email_mismatch", user.id);
  }

  try {
    await linkUser(user.id, String(me.id), token, me.github_username ?? null);
  } catch (e) {
    if (e instanceof HackatimeAlreadyLinkedException) {
      return reject(request, "already_linked", user.id);
    }
    return reject(request, "token_error", user.id);
  }

  return redirectTo("linked");
}
