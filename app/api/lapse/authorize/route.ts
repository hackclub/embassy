import { NextResponse, type NextRequest } from "next/server";
import { getActiveUser } from "@/lib/active-user";
import { getBaseUrl } from "@/lib/base-url";
import {
  lapseReturnCookieName,
  lapseReturnRedirect,
  safeLapseReturnPath,
} from "@/lib/lapse-return";
import {
  bindLapseState,
  buildLapseAuthorizeUrl,
  codeChallengeFor,
  isLapseConfigured,
  lapseStateCookieName,
  lapseVerifierCookieName,
  newCodeVerifier,
  newLapseState,
} from "@/lib/lapse";
import {
  rateLimit,
  RATE_LIMITS,
  createRateLimitResponse,
} from "@/lib/rate-limit";

export async function GET(request: NextRequest) {
  const user = await getActiveUser();
  if (!user) {
    return NextResponse.redirect(
      new URL("/api/auth/signin?callbackUrl=%2Fme", getBaseUrl()),
    );
  }

  const returnTo = safeLapseReturnPath(
    request.nextUrl.searchParams.get("returnTo"),
  );

  if (!isLapseConfigured()) {
    return lapseReturnRedirect(returnTo, "unconfigured");
  }

  const limit = await rateLimit(request, RATE_LIMITS.auth);
  if (!limit.allowed) {
    return createRateLimitResponse(
      limit,
      "Too many link attempts. Try again in a few minutes.",
    );
  }

  const state = newLapseState();
  const verifier = newCodeVerifier();
  const response = NextResponse.redirect(
    buildLapseAuthorizeUrl(state, codeChallengeFor(verifier)),
  );
  const cookieOptions = {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 600,
    secure: getBaseUrl().startsWith("https://"),
  };
  response.cookies.set(
    lapseStateCookieName(),
    bindLapseState(user.id, state),
    cookieOptions,
  );
  response.cookies.set(lapseVerifierCookieName(), verifier, cookieOptions);
  if (returnTo)
    response.cookies.set(lapseReturnCookieName(), returnTo, cookieOptions);
  return response;
}
