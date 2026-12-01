import { NextResponse, type NextRequest } from "next/server";
import { getActiveUser } from "@/lib/active-user";
import {
  bindStateToUser,
  buildAuthorizeUrl,
  getBaseUrl,
  isHackatimeConfigured,
  newOAuthState,
  stateCookieName,
} from "@/lib/hackatime";
import { rateLimit, RATE_LIMITS, createRateLimitResponse } from "@/lib/rate-limit";

export async function GET(request: NextRequest) {
  const user = await getActiveUser();
  if (!user) {
    return NextResponse.redirect(
      new URL("/api/auth/signin?callbackUrl=%2Fme", getBaseUrl())
    );
  }

  if (!isHackatimeConfigured()) {
    return NextResponse.redirect(new URL("/me/projects?hackatime=unconfigured", getBaseUrl()));
  }

  const rl = await rateLimit(request, RATE_LIMITS.auth);
  if (!rl.allowed) {
    return createRateLimitResponse(rl, "Too many link attempts. Try again in a few minutes.");
  }

  const state = newOAuthState();

  const res = NextResponse.redirect(buildAuthorizeUrl(state));
  res.cookies.set(stateCookieName(), bindStateToUser(user.id, state), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 600,
    secure: getBaseUrl().startsWith("https://"),
  });
  return res;
}
