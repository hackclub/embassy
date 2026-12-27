import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "@/auth";
import { isAuthBypassEnabled } from "@/lib/bypass";
import { contentSecurityPolicy } from "@/lib/security-headers";
import { imagePublicBase } from "@/lib/r2-public-url";
import { plausibleScriptUrl } from "@/lib/plausible";
import {
  canBypassMaintenance,
  isMaintenanceOn,
  isOpenDuringMaintenance,
  maintenancePath,
} from "@/lib/maintenance";
const publicPaths = [
  "/api/auth",
  "/api/logout",
  "/api/health",
  "/api/v1/queue",
  "/api/v1/budget",
  "/api/thesis/v1",
  "/api/hackatime/callback",
  "/api/feedback",
  "/api/visits",
  "/api/orders",
  "/guides",
  "/docs",
  "/api/webhooks/ari",
  "/api/webhooks/thesis",
  "/api/thesis/hackatime",
  "/api/webhooks/slack/interactivity",
  "/api/webhooks/slack/events",
  "/api/mcp",
  "/api/oauth",
  "/.well-known",
  "/oauth",
  "/api/images",
  "/monitoring",
  "/auth/popup-close",
  "/auth/signin",
  "/submit",
  "/migrating",
  "/vote",
  "/r",
  "/u",
  "/invite",
  "/track",
  "/recipient",
  "/logout",
  "/_next",
  "/favicon.ico",
  "/robots.txt",
  "/sitemap.xml",
];

const staticAssetPattern =
  /\.(png|jpe?g|gif|svg|ico|webp|avif|css|js|map|txt|xml|json|woff2?|otf|ttf|eot)$/i;

const requestIdPattern = /^[A-Za-z0-9_.:-]{1,64}$/;

function isPublicPath(pathname: string): boolean {
  if (pathname === "/") return true;
  if (
    publicPaths.some((publicPath) => pathname === publicPath || pathname.startsWith(publicPath + "/"))
  ) {
    return true;
  }
  if (pathname.startsWith("/api/")) return false;
  return staticAssetPattern.test(pathname);
}

export async function proxy(request: NextRequest) {
  const inbound = request.headers.get("x-request-id");
  const requestId =
    inbound && requestIdPattern.test(inbound) ? inbound : crypto.randomUUID();
  const nonce = crypto.randomUUID();
  const csp = contentSecurityPolicy(
    nonce,
    process.env.NODE_ENV === "development",
    {
      imageUrl: imagePublicBase() ?? undefined,
      sentryDsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
      analyticsScriptUrl: plausibleScriptUrl(),
    },
  );
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  let response = NextResponse.next({ request: { headers: requestHeaders } });

  const { pathname, search } = request.nextUrl;

  const blockedByMaintenance =
    isMaintenanceOn() &&
    !isOpenDuringMaintenance(pathname) &&
    !canBypassMaintenance((await auth())?.user?.email);

  if (blockedByMaintenance) {
    response = pathname.startsWith("/api/")
      ? NextResponse.json(
          { error: "down_for_migration" },
          { status: 503, headers: { "Retry-After": "300" } },
        )
      : NextResponse.rewrite(new URL(maintenancePath, request.url), {
          request: { headers: requestHeaders },
        });
  } else if (!isPublicPath(pathname) && !isAuthBypassEnabled()) {
    const session = await auth();
    if (!session?.user) {
      const signInUrl = new URL("/auth/signin", request.url);
      signInUrl.searchParams.set("callbackUrl", pathname + search);
      response = NextResponse.redirect(signInUrl);
    } else if (
      !session.user.discoverySource &&
      pathname !== "/welcome" &&
      !pathname.startsWith("/api/")
    ) {
      const welcomeUrl = new URL("/welcome", request.url);
      welcomeUrl.searchParams.set("next", pathname + search);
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
