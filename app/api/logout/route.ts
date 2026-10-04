import { NextResponse } from "next/server";
import { signOut } from "@/auth";
import { getBaseUrl, stateCookieName } from "@/lib/hackatime";
import {
  stateCookieName as lapseStateCookieName,
  verifierCookieName as lapseVerifierCookieName,
} from "@/lib/lapse";
import { isSameOrigin } from "@/lib/same-origin";

// Not /api/auth/logout: app/api/auth/[...nextauth] catches that whole
// segment, so a sibling route.ts collides with it at build time.

/**
 * OAuth state/verifier cookies outlive the session that minted them (their own
 * 10 minute TTL). Signing out has to take them with it, or an abandoned link
 * flow can still be redeemed by whoever signs in next on this browser.
 *
 * Session revocation itself is not here: `signOut` emits Auth.js' `signOut`
 * event, which carries the token `jti` and writes the Redis revocation — one
 * place covers this route and the /api/auth/signout confirm page alike.
 */
function clearOAuthCookies(res: NextResponse): NextResponse {
  res.cookies.delete(stateCookieName());
  res.cookies.delete(lapseStateCookieName());
  res.cookies.delete(lapseVerifierCookieName());
  return res;
}

/** One-step logout for surfaces with no session UI to hang a confirm page off
 * (`/me`). Still goes through Auth.js so the JWT cookie is invalidated the
 * same way the built-in handler does it. */
export async function POST(request: Request) {
  if (!isSameOrigin(request, getBaseUrl())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  // redirect: false returns the URL instead of throwing NEXT_REDIRECT; the
  // cookie writes happen before that branch.
  await signOut({ redirect: false, redirectTo: "/" });
  // 303 so the follow-up is a GET, not a re-POST to a route with no session.
  return clearOAuthCookies(
    NextResponse.redirect(new URL("/", getBaseUrl()), 303),
  );
}

/** A GET logout is triggerable cross-site from an `<img>`, so GET forwards to
 * Auth.js' CSRF-checked confirm page instead of clearing anything itself. */
export async function GET(request: Request) {
  return NextResponse.redirect(new URL("/api/auth/signout", request.url));
}
