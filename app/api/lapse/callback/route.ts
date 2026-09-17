import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/org";
import {
  exchangeCodeForToken,
  fetchMe,
  getBaseUrl,
  LapseAlreadyLinkedException,
  linkUser,
  stateCookieName,
  verifierCookieName,
} from "@/lib/lapse";

function redirectTo(request: NextRequest, status: string): NextResponse {
  const res = NextResponse.redirect(new URL(`/me?lapse=${status}`, getBaseUrl()));
  res.cookies.delete(stateCookieName());
  res.cookies.delete(verifierCookieName());
  return res;
}

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(
      new URL("/api/auth/signin?callbackUrl=%2Fme", getBaseUrl())
    );
  }

  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const state = params.get("state");
  const expectedState = request.cookies.get(stateCookieName())?.value;
  const verifier = request.cookies.get(verifierCookieName())?.value;

  if (!state || !expectedState || state !== expectedState || !verifier) {
    return redirectTo(request, "state_mismatch");
  }

  if (params.get("error") || !code) {
    return redirectTo(request, "denied");
  }

  const token = await exchangeCodeForToken(code, verifier);
  if (!token) {
    return redirectTo(request, "token_error");
  }

  const me = await fetchMe(token.access_token);
  if (!me) {
    return redirectTo(request, "token_error");
  }

  try {
    await linkUser(user.id, me.id, token);
  } catch (e) {
    if (e instanceof LapseAlreadyLinkedException) {
      return redirectTo(request, "already_linked");
    }
    return redirectTo(request, "token_error");
  }

  return redirectTo(request, "linked");
}
