import path from "node:path";
import type { NextConfig } from "next";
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
  poweredByHeader: false,
  experimental: {
    serverActions: {
      bodySizeLimit: "6mb",
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: Object.entries(BASE_HEADERS).map(([key, value]) => ({ key, value })),
      },
    ];
  },
  turbopack: {
    root: path.join(__dirname),
  },
  images: {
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

export default withSentryConfig(nextConfig, {
  // For all available options, see:
  // https://www.npmjs.com/package/@sentry/webpack-plugin#options

  org: "hack-club-r9",

  project: "javascript-nextjs",

  // Only print logs for uploading source maps in CI
  silent: !process.env.CI,

  // For all available options, see:
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/

  // Upload a larger set of source maps for prettier stack traces (increases build time)
  widenClientFileUpload: true,

  // Route browser requests to Sentry through a Next.js rewrite to circumvent ad-blockers.
  // This can increase your server load as well as your hosting bill.
  // Note: Check that the configured route will not match with your Next.js middleware, otherwise reporting of client-
  // side errors will fail.
  //
  // NOTE: currently disabled — proxy.ts gates every non-public path on a
  // session and would redirect unauthenticated /monitoring (envelope POSTs)
  // to /api/auth/signin, silently dropping client errors/transactions.
  // Re-enable only with a matching PUBLIC_PATHS entry in proxy.ts plus a
  // CSP connect-src allowance in lib/security-headers.ts.
  // tunnelRoute: "/monitoring",

  webpack: {
    // Enables automatic instrumentation of Vercel Cron Monitors. (Does not yet work with App Router route handlers.)
    // See the following for more information:
    // https://docs.sentry.io/product/crons/
    // https://vercel.com/docs/cron-jobs
    automaticVercelMonitors: true,

    // Tree-shaking options for reducing bundle size
    treeshake: {
      // Automatically tree-shake Sentry logger statements to reduce bundle size
      removeDebugLogging: true,
    },
  }
});
