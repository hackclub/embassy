import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "@/auth";
import { isAuthBypassEnabled } from "@/lib/bypass";
import { contentSecurityPolicy } from "@/lib/security-headers";
import { imagePublicBase } from "@/lib/r2-public-url";

const PUBLIC_PATHS = [
  // APIs do their own auth (keys, 401 JSON, rate limits)
  "/api/auth",
  "/api/health",
  "/api/feedback",
  "/api/orders",
  "/api/webhooks/ari",
  // Public image delivery (unguessable server-generated keys; route validates strictly)
  "/api/images",
  // Public pages
  "/submit",
  "/vote",
  "/track",
  "/recipient",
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
  // Per-request nonce for the layout's rendered scripts; static files excluded
  // by the matcher must never receive a cached CSP.
  const nonce = crypto.randomUUID();
  const csp = contentSecurityPolicy(nonce, process.env.NODE_ENV === "development", {
    // Must be the same base the uploader writes into, or the CSP blocks the
    // very images the app just stored.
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
      const signInUrl = new URL("/api/auth/signin", request.url);
      signInUrl.searchParams.set("callbackUrl", pathname);
      response = NextResponse.redirect(signInUrl);
    }
  }

  response.headers.set("x-request-id", requestId);
  // Keep frame protection enforced, including redirects. The full nonce policy
  // is report-only until representative production flows have been audited.
  // No reporting endpoint is configured: violations are visible in devtools.
  response.headers.set("Content-Security-Policy", "frame-ancestors 'none'");
  response.headers.set("Content-Security-Policy-Report-Only", csp);
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)",
  ],
};
