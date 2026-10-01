import { NextResponse } from "next/server";
import { signOut } from "@/auth";
import { getBaseUrl } from "@/lib/hackatime";
import { isSameOrigin } from "@/lib/same-origin";

// Lives at /api/logout, not /api/auth/logout: app/api/auth/[...nextauth] is a
// catch-all for that whole segment, so a sibling route.ts there collides with
// it at build time.

/**
 * One-step logout, for the surfaces Auth.js' own GET /api/auth/signout doesn't
 * reach — `/me` has no session UI to hang a confirm page off. Everything still
 * goes through Auth.js so the JWT cookie is invalidated the same way the
 * built-in handler does it.
 */
export async function POST(request: Request) {
  if (!isSameOrigin(request, getBaseUrl())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  // `redirect: false` makes Auth.js write the invalidated-cookie headers and
  // hand back the URL instead of throwing NEXT_REDIRECT — the cookie writes
  // happen before that branch, so the session is cleared either way, and the
  // redirect below stays a real, readable return.
  await signOut({ redirect: false, redirectTo: "/" });
  // 303 so the browser follows up with a GET rather than re-POSTing to a route
  // that no longer has a session to act on.
  return NextResponse.redirect(new URL("/", getBaseUrl()), 303);
}

/**
 * A GET logout is triggerable cross-site from an `<img>`, so GET can't clear
 * the session directly. It lands on Auth.js' own CSRF-checked confirm page
 * instead, which makes the address bar and old bookmarks work.
 */
export async function GET(request: Request) {
  return NextResponse.redirect(new URL("/api/auth/signout", request.url));
}
