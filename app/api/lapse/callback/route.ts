import { NextResponse, type NextRequest } from "next/server";
import { getActiveUser } from "@/lib/active-user";
import { getBaseUrl } from "@/lib/base-url";
import { logLinkRejection } from "@/lib/hackatime";
import { lapseReturnCookieName, lapseReturnRedirect } from "@/lib/lapse-return";
import {
  completeLapseLink,
  lapseStateCookieName,
  lapseVerifierCookieName,
} from "@/lib/lapse";
import {
  rateLimit,
  RATE_LIMITS,
  createRateLimitResponse,
} from "@/lib/rate-limit";

function redirectTo(
  status: string,
  returnTo: string | undefined,
): NextResponse {
  const response = lapseReturnRedirect(returnTo, status);
  const clearOptions = {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 0,
    secure: getBaseUrl().startsWith("https://"),
  };
  for (const name of [
    lapseStateCookieName(),
    lapseVerifierCookieName(),
    lapseReturnCookieName(),
  ])
    response.cookies.set(name, "", clearOptions);
  return response;
}

export async function GET(request: NextRequest) {
  const user = await getActiveUser();
  if (!user) {
    return NextResponse.redirect(
      new URL("/api/auth/signin?callbackUrl=%2Fme", getBaseUrl()),
    );
  }

  const limit = await rateLimit(request, RATE_LIMITS.auth);
  if (!limit.allowed) {
    return createRateLimitResponse(
      limit,
      "Too many link attempts. Try again in a few minutes.",
    );
  }

  const params = request.nextUrl.searchParams;
  const status = await completeLapseLink({
    userId: user.id,
    code: params.get("code"),
    providerError: Boolean(params.get("error")),
    state: params.get("state"),
    boundCookie: request.cookies.get(lapseStateCookieName())?.value,
    verifier: request.cookies.get(lapseVerifierCookieName())?.value,
  });

  if (status !== "linked" && status !== "denied") {
    await logLinkRejection({
      provider: "lapse",
      userId: user.id,
      reason: status,
      request,
    });
  }
  return redirectTo(
    status,
    request.cookies.get(lapseReturnCookieName())?.value,
  );
}
