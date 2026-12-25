import { NextResponse, type NextRequest } from "next/server";
import { signOut } from "@/auth";
import { getBaseUrl, stateCookieName } from "@/lib/hackatime";
import { isSameOrigin } from "@/lib/same-origin";

export const dynamic = "force-dynamic";

function clearOAuthCookies(res: NextResponse): NextResponse {
  res.cookies.delete(stateCookieName());
  return res;
}

// GET never signs anyone out; it bounces to Auth.js's CSRF-checked confirm page
// so a cross-site <img src="/logout"> cannot log a victim out.
export async function GET(request: NextRequest) {
  return NextResponse.redirect(new URL("/api/auth/signout?callbackUrl=/", request.url));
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