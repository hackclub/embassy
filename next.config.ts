import path from "node:path";
import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

// Defense-in-depth baseline headers. Caddy still fronts the app and can add
// more, but these ship however it's reached. CSP is only frame-ancestors: a
// full script-src would break Next's inline runtime without nonces.
const BASE_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
};

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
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
    remotePatterns: [
      { protocol: "https", hostname: "*.hackclub.com" },
      { protocol: "https", hostname: "*.hackclub-assets.com" }, // cdn and stuff
      { protocol: "https", hostname: "avatars.githubusercontent.com" },
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
      // dev-only: app-served R2 objects at localhost (no-ops in production builds)
      ...(process.env.NODE_ENV === "production"
        ? []
        : [{ protocol: "http" as const, hostname: "localhost" }, { protocol: "http" as const, hostname: "127.0.0.1" }]),
    ],
  },
};

// uploads source maps only when SENTRY_ORG/PROJECT/AUTH_TOKEN are set at build time
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  silent: true,
  telemetry: false,
});
