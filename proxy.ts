import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "@/auth";
import { isAuthBypassEnabled } from "@/lib/bypass";
import { contentSecurityPolicy } from "@/lib/security-headers";
import { imagePublicBase } from "@/lib/r2-public-url";

const PUBLIC_PATHS = [
  "/api/auth",
  "/api/logout",
  "/api/health",
  // OAuth callbacks land here from the provider's redirect. The browser arrives
  // from hackatime.hackclub.com with no Embassy session cookie yet, so gating
  // this on a session bounced it to signin and the code exchange never ran.
  "/api/hackatime/callback",
  "/api/feedback",
  "/api/orders",
  "/api/webhooks/ari",
  "/api/images",
  // Sentry's browser-side tunnel (tunnelRoute in next.config.ts). Envelope
  // POSTs arrive here with no session cookie, so gating the path on auth bounced
  // them to /api/auth/signin and every client event was dropped.
  "/monitoring",
  "/auth/popup-close",
  "/submit",
  "/vote",
  "/track",
  "/recipient",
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
  if (pathname.startsWith("/api/")) return false;
  return STATIC_ASSET_PATTERN.test(pathname);
}

export async function proxy(request: NextRequest) {
  const inbound = request.headers.get("x-request-id");
  const requestId = inbound && REQUEST_ID_PATTERN.test(inbound) ? inbound : crypto.randomUUID();
  const nonce = crypto.randomUUID();
  const csp = contentSecurityPolicy(nonce, process.env.NODE_ENV === "development", {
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
    } else if (
      !session.user.discoverySource &&
      pathname !== "/welcome" &&
      !pathname.startsWith("/api/")
    ) {
      const welcomeUrl = new URL("/welcome", request.url);
      welcomeUrl.searchParams.set("next", pathname);
      response = NextResponse.redirect(welcomeUrl);
    }
  }

  response.headers.set("x-request-id", requestId);
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("Content-Security-Policy-Report-Only", csp);
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)",
  ],
};
