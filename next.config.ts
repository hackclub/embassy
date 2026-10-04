import path from "node:path";
import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import { imagePublicBase } from "./lib/r2-public-url";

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

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase());
}

// Shop item images, project screenshots and the like are served from the
// configured public image origin and are rendered through next/image, which
// throws on an unlisted host — so the origin has to be here or the whole page
// 500s. Derived from exactly the source of truth the CSP's img-src uses
// (lib/r2-public-url.ts imagePublicBase()), never a wildcard and never a host
// taken from user input: one origin, straight out of config.
function configuredImagePattern(): {
  protocol: "http" | "https";
  hostname: string;
  port?: string;
}[] {
  // No R2_PUBLIC_URL means imagePublicBase() falls back to AUTH_URL, i.e. the
  // app's own origin — which next/image already serves without a pattern (and
  // which `img-src 'self'` already covers). Adding it would widen nothing.
  if (!(process.env.R2_PUBLIC_URL ?? "").trim()) return [];

  let url: URL;
  try {
    url = new URL(imagePublicBase() ?? "");
  } catch {
    return [];
  }
  // Host-only (a raw env value can carry CSP delimiters), no credentials, and a
  // hostname charset check. Anything else is dropped rather than guessed at.
  if (url.username || url.password) return [];
  if (!/^[a-z0-9.:[\]-]+$/i.test(url.hostname)) return [];

  const port = url.port ? { port: url.port } : {};
  if (url.protocol === "https:") {
    return [{ protocol: "https", hostname: url.hostname, ...port }];
  }
  // Plain http is accepted ONLY for loopback. That is not a production
  // concession — a bucket origin is https — it is what makes a local run work:
  // R2_PUBLIC_URL legitimately points at http://localhost:3000/api/images when
  // there is no bucket, and next/image refuses an unlisted host either way.
  // Loopback cannot be an exfiltration target, so this widens nothing.
  if (url.protocol === "http:" && isLoopbackHost(url.hostname)) {
    return [{ protocol: "http", hostname: url.hostname, ...port }];
  }
  return [];
}

// Whether this deployment is *configured* for loopback. Deliberately keyed off
// config rather than NODE_ENV: `bun run build && bun start` on a laptop is a
// production build pointed at localhost, and gating on NODE_ENV dropped the
// loopback patterns exactly there — which broke /me/shop images with
// `"url" parameter is not allowed` while `next dev` worked fine.
function isLoopbackDeployment(): boolean {
  for (const raw of [process.env.R2_PUBLIC_URL ?? "", process.env.AUTH_URL ?? ""]) {
    if (!raw.trim()) continue;
    try {
      if (isLoopbackHost(new URL(raw).hostname)) return true;
    } catch {
      /* unparseable: not loopback */
    }
  }
  return false;
}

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
    // Next refuses any upstream image whose hostname resolves to a private IP,
    // as an SSRF guard. /api/images is *this app's own* route, so on a local
    // run the optimiser would be fetching from itself and the guard fires:
    //   "hostname resolved to private IP [::1, 127.0.0.1]"
    //
    // It is enabled only when this deployment is configured for loopback, which
    // is derived from R2_PUBLIC_URL/AUTH_URL rather than NODE_ENV — so a real
    // deployment leaves it false and keeps the SSRF guard fully intact. There is
    // no SSRF exposure here even when true: the host is fixed by config, not by
    // request input, and it can only ever be the loopback interface.
    dangerouslyAllowLocalIP: isLoopbackDeployment(),
    remotePatterns: [
      { protocol: "https", hostname: "*.hackclub.com" },
      { protocol: "https", hostname: "*.hackclub-assets.com" }, // cdn and stuff
      { protocol: "https", hostname: "avatars.githubusercontent.com" },
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
      ...configuredImagePattern(),
      // Loopback, but only when this deployment is actually configured for it.
      // No `port`: an omitted port matches any, which is what lets the same
      // entry serve localhost:3000 and localhost:3001 without a rebuild.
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

// uploads source maps only when SENTRY_ORG/PROJECT/AUTH_TOKEN are set at build time
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  silent: true,
  telemetry: false,
});
