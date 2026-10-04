import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/org";
import {
  exchangeCodeForToken,
  fetchMe,
  getBaseUrl,
  LapseAlreadyLinkedException,
  linkUser,
  readBoundState,
  stateCookieName,
  verifierCookieName,
} from "@/lib/lapse";
import { logLinkRejection } from "@/lib/hackatime";
import { rateLimit, RATE_LIMITS, createRateLimitResponse } from "@/lib/rate-limit";

function redirectTo(status: string): NextResponse {
  const res = NextResponse.redirect(new URL(`/me?lapse=${status}`, getBaseUrl()));
  res.cookies.delete(stateCookieName());
  res.cookies.delete(verifierCookieName());
  return res;
}

/** Every refusal is logged and persisted: these statuses are otherwise the
 * only trace of a CSRF'd link attempt or an account-takeover probe. */
async function reject(
  request: NextRequest,
  status: string,
  userId: string,
): Promise<NextResponse> {
  await logLinkRejection({ provider: "lapse", userId, reason: status, request });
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
  const verifier = request.cookies.get(verifierCookieName())?.value;

  if (!state || !bound || state !== bound.state || !verifier) {
    return reject(request, "state_mismatch", user.id);
  }

  // See hackatime/callback: the state cookie is not scoped to the session that
  // made it, so it also has to name the user it is being redeemed by.
  if (bound.userId !== user.id) {
    return reject(request, "state_mismatch", user.id);
  }

  if (params.get("error") || !code) {
    return redirectTo("denied");
  }

  const token = await exchangeCodeForToken(code, verifier);
  if (!token) {
    return reject(request, "token_error", user.id);
  }

  const me = await fetchMe(token.access_token);
  if (!me) {
    return reject(request, "token_error", user.id);
  }

  // Lapse exposes no verified email on /api/user/myself, so the identity gate
  // is the Hack Club Slack id it does expose. Both sides come from the same
  // Hack Club identity system, so an equal, non-empty Slack id means the maker
  // who started this flow is the maker Lapse just authorised — the direct
  // analogue of Hackatime's verified-email check. Fails closed: a maker whose
  // HCA profile carries no Slack id, or a Lapse account with none registered,
  // is refused rather than linked to whoever is signed in.
  //
  // The session's slackId is read defensively: the local dev bypass identity
  // has none, and this is a claim, not a field getCurrentUser guarantees.
  const userSlackId =
    (user as { slackId?: string | null }).slackId?.trim().toUpperCase() ?? "";
  const lapseSlackId = me.slackId?.trim().toUpperCase() ?? "";
  if (!userSlackId || !lapseSlackId || userSlackId !== lapseSlackId) {
    return reject(request, "identity_mismatch", user.id);
  }

  try {
    await linkUser(user.id, me.id, token);
  } catch (e) {
    if (e instanceof LapseAlreadyLinkedException) {
      return reject(request, "already_linked", user.id);
    }
    return reject(request, "token_error", user.id);
  }

  return redirectTo("linked");
}
