import { NextResponse } from "next/server";
import { signOut } from "@/auth";
import { getBaseUrl, stateCookieName } from "@/lib/hackatime";
import {
  stateCookieName as lapseStateCookieName,
  verifierCookieName as lapseVerifierCookieName,
} from "@/lib/lapse";
import { isSameOrigin } from "@/lib/same-origin";

function clearOAuthCookies(res: NextResponse): NextResponse {
  res.cookies.delete(stateCookieName());
  res.cookies.delete(lapseStateCookieName());
  res.cookies.delete(lapseVerifierCookieName());
  return res;
}

export async function POST(request: Request) {
  if (!isSameOrigin(request, getBaseUrl())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  await signOut({ redirect: false, redirectTo: "/" });
  return clearOAuthCookies(
    NextResponse.redirect(new URL("/", getBaseUrl()), 303),
  );
}

export async function GET(request: Request) {
  return NextResponse.redirect(new URL("/api/auth/signout", request.url));
}
