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
