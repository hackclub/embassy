import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "@/auth";
import { isAuthBypassEnabled } from "@/lib/bypass";
import { contentSecurityPolicy } from "@/lib/security-headers";
import { imagePublicBase } from "@/lib/r2-public-url";

const PUBLIC_PATHS = [
  // APIs do their own auth (keys, 401 JSON, rate limits)
  "/api/auth",
  // Terminates the caller's own session and reads nothing. Public so that an
  // expired session can still be cleared — a gated logout bounces the user to
  // sign-in with the stale cookie still set.
  "/api/logout",
  "/api/health",
  "/api/feedback",
  "/api/orders",
  "/api/webhooks/ari",
  // Public image delivery (unguessable server-generated keys; route validates strictly)
  "/api/images",
  // Popup login flow: the OAuth callback lands here, posts a message to the
  // opener and closes itself. Public so a failed login doesn't bounce into
  // another sign-in redirect loop.
  "/auth/popup-close",
  // Public pages
  "/submit",
  "/vote",
  "/track",
  "/recipient",
  // The confirm page for the above: reads the session to personalise the copy
  // and renders "already logged out" when there isn't one. Gating it would
  // bounce a stale session to sign-in instead of letting it be cleared.
  "/logout",
  "/_next",
  "/favicon.ico",
  "/robots.txt",
  "/sitemap.xml",
];

const STATIC_ASSET_PATTERN = /\.(png|jpe?g|gif|svg|ico|webp|avif|css|js|map|txt|xml|json|woff2?|otf|ttf|eot)$/i;

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;

function isPublicPath(pathname: string): boolean {
  if (pathname === "/") return true;
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    return true;
  }
  // API routes never fall back to the extension whitelist.
  if (pathname.startsWith("/api/")) return false;
  return STATIC_ASSET_PATTERN.test(pathname);
}

export async function proxy(request: NextRequest) {
  const inbound = request.headers.get("x-request-id");
  const requestId = inbound && REQUEST_ID_PATTERN.test(inbound) ? inbound : crypto.randomUUID();
  const nonce = crypto.randomUUID();
  const csp = contentSecurityPolicy(nonce, process.env.NODE_ENV === "development", {
    // Must match the uploader's base, or CSP blocks stored images.
    imageUrl: imagePublicBase() ?? undefined,
    sentryDsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  let response = NextResponse.next({ request: { headers: requestHeaders } });

  const { pathname } = request.nextUrl;

  if (!isPublicPath(pathname) && !isAuthBypassEnabled()) {
    const session = await auth();
    if (!session?.user) {
      // Generic sign-in page via full-page redirect. Do NOT point this at
      // /api/auth/signin/hackclub: in Auth.js v5 only POST starts the
      // provider flow, and a GET there throws UnknownAction
      // (surfaced as error=Configuration).
      const signInUrl = new URL("/api/auth/signin", request.url);
      signInUrl.searchParams.set("callbackUrl", pathname);
      response = NextResponse.redirect(signInUrl);
    } else if (
      !session.user.discoverySource &&
      pathname !== "/welcome" &&
      !pathname.startsWith("/api/")
    ) {
      // Makers who haven't answered the welcome question yet (new signups
      // and pre-existing accounts alike) go answer it first. /api/* stays
      // open: API routes enforce their own auth, and bouncing JSON clients
      // through an HTML page breaks them in confusing ways.
      const welcomeUrl = new URL("/welcome", request.url);
      welcomeUrl.searchParams.set("next", pathname);
      response = NextResponse.redirect(welcomeUrl);
    }
  }

  response.headers.set("x-request-id", requestId);
  // Enforced, not just reported. The policy already carries
  // `frame-ancestors 'none'`, so this is a strict superset of the baseline that
  // used to be the only enforced header — the nonce, `strict-dynamic`,
  // `object-src 'none'`, `base-uri 'self'` and `form-action 'self'` were
  // previously generated, forwarded to the renderer and then discarded, which
  // left reflected or stored XSS free to execute.
  //
  // next.config.ts still sets a static `frame-ancestors 'none'` on every path.
  // Browsers intersect multiple policies rather than replacing, and both agree
  // on that directive, so the effective result is this policy.
  response.headers.set("Content-Security-Policy", csp);
  // Kept alongside enforcement so violations stay visible in the report stream
  // while rollout is observed.
  response.headers.set("Content-Security-Policy-Report-Only", csp);
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)",
  ],
};
