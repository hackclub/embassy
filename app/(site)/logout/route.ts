import { NextResponse, type NextRequest } from "next/server";
import { signOut } from "@/auth";
import { getBaseUrl, stateCookieName } from "@/lib/hackatime";
import {
  stateCookieName as lapseStateCookieName,
  verifierCookieName as lapseVerifierCookieName,
} from "@/lib/lapse";

export const dynamic = "force-dynamic";

function clearOAuthCookies(res: NextResponse): NextResponse {
  res.cookies.delete(stateCookieName());
  res.cookies.delete(lapseStateCookieName());
  res.cookies.delete(lapseVerifierCookieName());
  return res;
}

export async function GET(request: NextRequest) {
  await signOut({ redirect: false, redirectTo: "/" });
  return clearOAuthCookies(
    NextResponse.redirect(new URL("/", getBaseUrl(request.url)), 303),
  );
}