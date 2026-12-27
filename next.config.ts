import path from "node:path";
import type { NextConfig } from "next";
import createMDX from "@next/mdx";
import { withSentryConfig } from "@sentry/nextjs/config";
import { imagePublicBase } from "./lib/r2-public-url";

const BASE_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
};

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase());
}

function configuredImagePattern(): {
  protocol: "http" | "https";
  hostname: string;
  port?: string;
}[] {
  if (!(process.env.R2_PUBLIC_URL ?? "").trim()) return [];

  let url: URL;
  try {
    url = new URL(imagePublicBase() ?? "");
  } catch {
    return [];
  }
  if (url.username || url.password) return [];
  if (!/^[a-z0-9.:[\]-]+$/i.test(url.hostname)) return [];

  const port = url.port ? { port: url.port } : {};
  if (url.protocol === "https:") {
    return [{ protocol: "https", hostname: url.hostname, ...port }];
  }
  if (url.protocol === "http:" && isLoopbackHost(url.hostname)) {
    return [{ protocol: "http", hostname: url.hostname, ...port }];
  }
  return [];
}

function isLoopbackDeployment(): boolean {
  for (const raw of [process.env.R2_PUBLIC_URL ?? "", process.env.AUTH_URL ?? ""]) {
    if (!raw.trim()) continue;
    try {
      if (isLoopbackHost(new URL(raw).hostname)) return true;
    } catch {}
  }
  return false;
}

const nextConfig: NextConfig = {
  output: "standalone",
  deploymentId: process.env.NEXT_DEPLOYMENT_ID || `build-${Date.now()}`,
  outputFileTracingIncludes: {
    "/guides/**": ["./content/guides/**"],
    // the Slack bot answers from the guides and docs
    "/api/webhooks/slack/events": ["./content/guides/**", "./content/docs/**"],
    // read from disk by the link preview picture
    "/u/**": ["./lib/profile/preview/fonts/**"],
  },
  poweredByHeader: false,
  experimental: {
    serverActions: {
      bodySizeLimit: "6mb",
    },
  },
  async redirects() {
    return [
      { source: "/guides/start-a-project", destination: "/docs", permanent: false },
      { source: "/guides/hardware", destination: "/docs/shippingHardware", permanent: false },
      { source: "/guides/shipping", destination: "/docs/whatIsShipping", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: Object.entries(BASE_HEADERS).map(([key, value]) => ({ key, value })),
      },
      // next/image adds ?dpl= to unoptimized public files, so each deploy gets new urls.
      // only real files are listed: a pattern on the extension would also cache pages like /me/x.png
      ...[
        "/embassy-logo.png",
        "/embassy-passport.png",
        "/java-card.avif",
        "/stuff/:file([^/]+\\.(?:png|jpg|webp))",
      ].map((source) => ({
        source,
        has: [{ type: "query" as const, key: "dpl" }],
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      })),
      // later entries win, so this tightens the base referrer policy
      {
        source: "/u/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
  turbopack: {
    root: path.join(__dirname),
  },
  images: {
    minimumCacheTTL: 24 * 60 * 60,
    dangerouslyAllowLocalIP: isLoopbackDeployment(),
    remotePatterns: [
      { protocol: "https", hostname: "*.hackclub.com" },
      { protocol: "https", hostname: "*.hackclub-assets.com" },
      { protocol: "https", hostname: "avatars.githubusercontent.com" },
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
      ...configuredImagePattern(),
      ...(isLoopbackDeployment()
        ? [
            { protocol: "http" as const, hostname: "localhost" },
            { protocol: "http" as const, hostname: "127.0.0.1" },
            { protocol: "http" as const, hostname: "[::1]" },
          ]
        : []),
    ],
  },
};

// turbopack only takes plugins by name
const withMDX = createMDX({ options: { remarkPlugins: ["remark-gfm"] } });

export default withSentryConfig(withMDX(nextConfig), {

  org: process.env.SENTRY_ORG ?? "",

  project: process.env.SENTRY_PROJECT ?? "",

  silent: !process.env.CI,


  widenClientFileUpload: true,

  tunnelRoute: "/monitoring",

  webpack: {
    automaticVercelMonitors: true,

    treeshake: {
      removeDebugLogging: true,
    },
  }
});
