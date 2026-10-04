import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/org";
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
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(
      new URL("/api/auth/signin?callbackUrl=%2Fme", getBaseUrl())
    );
  }

  if (!isHackatimeConfigured()) {
    return NextResponse.redirect(new URL("/me?hackatime=unconfigured", getBaseUrl()));
  }

  // Every hit mints a fresh state plus cookie and a provider round trip.
  const rl = await rateLimit(request, RATE_LIMITS.auth);
  if (!rl.allowed) {
    return createRateLimitResponse(rl, "Too many link attempts — try again in a few minutes.");
  }

  const state = newOAuthState();

  const res = NextResponse.redirect(buildAuthorizeUrl(state));
  // `<userId>.<state>`: the callback only accepts this cookie when the embedded
  // id is the user it is currently authenticated as, so a state left behind by
  // an abandoned flow cannot resolve against the next maker to sign in.
  res.cookies.set(stateCookieName(), bindStateToUser(user.id, state), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 600,
    secure: getBaseUrl().startsWith("https://"),
  });
  return res;
}
