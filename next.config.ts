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
  experimental: {
    serverActions: {
      // Next's default is 1MB. The recipient passport photo is posted as a
      // Server Action and validated against MAX_FILE_SIZE (5MB) in
      // app/actions/recipient.ts, with the UI advertising "up to 5MB" — so
      // every photo between 1MB and 5MB was being rejected by the platform
      // before the action's own validation ever ran. Headroom over MAX_FILE_SIZE
      // covers the multipart form-data envelope around the file itself.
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
    formats: ["image/avif", "image/webp"],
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
