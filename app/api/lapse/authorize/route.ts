import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/org";
import {
  bindStateToUser,
  buildAuthorizeUrl,
  getBaseUrl,
  isLapseConfigured,
  newCodeVerifier,
  newOAuthState,
  stateCookieName,
  verifierCookieName,
} from "@/lib/lapse";
import { rateLimit, RATE_LIMITS, createRateLimitResponse } from "@/lib/rate-limit";

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(
      new URL("/api/auth/signin?callbackUrl=%2Fme", getBaseUrl())
    );
  }

  if (!isLapseConfigured()) {
    return NextResponse.redirect(new URL("/me?lapse=unconfigured", getBaseUrl()));
  }

  // Every hit mints a fresh state, PKCE verifier and cookie pair.
  const rl = await rateLimit(request, RATE_LIMITS.auth);
  if (!rl.allowed) {
    return createRateLimitResponse(rl, "Too many link attempts — try again in a few minutes.");
  }

  const state = newOAuthState();
  const verifier = newCodeVerifier();
  const secure = getBaseUrl().startsWith("https://");
  const cookie = { httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: 600, secure };

  const res = NextResponse.redirect(await buildAuthorizeUrl(state, verifier));
  // See hackatime/authorize: the cookie carries the initiating user, the
  // provider only ever sees the random half.
  res.cookies.set(stateCookieName(), bindStateToUser(user.id, state), cookie);
  res.cookies.set(verifierCookieName(), verifier, cookie);
  return res;
}
