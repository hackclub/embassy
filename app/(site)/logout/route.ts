import { NextResponse, type NextRequest } from "next/server";
import { signOut } from "@/auth";
import { getBaseUrl, stateCookieName } from "@/lib/hackatime";

export const dynamic = "force-dynamic";

function clearOAuthCookies(res: NextResponse): NextResponse {
  res.cookies.delete(stateCookieName());
  return res;
}

export async function GET(request: NextRequest) {
  await signOut({ redirect: false, redirectTo: "/" });
  return clearOAuthCookies(
    NextResponse.redirect(new URL("/", getBaseUrl(request.url)), 303),
  );
}