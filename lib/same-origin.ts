import { isTrustedProxy } from "@/lib/client-ip";

// Dependency-free and parameterised on `baseUrl` so it stays unit testable
// without importing auth or app config (mock.module is process-global in bun).
// lib/client-ip.ts is likewise dependency-free -- it only reads an env var -- so
// importing isTrustedProxy from it preserves both properties.

/**
 * True when `request` may be trusted as having come from this app.
 *
 * `Origin` is absent on same-origin form posts and non-browser clients, so its
 * absence passes; callers must pair this with a non-GET method and the
 * `sec-fetch-site` check.
 *
 * Anchors on `Host`, not `request.url`: Next.js rebuilds `request.url` from
 * `AUTH_URL`, so behind a proxy the two name different origins.
 *
 * `X-Forwarded-Host` / `X-Forwarded-Proto` are read ONLY when TRUST_PROXY is
 * on, mirroring lib/client-ip.ts. Previously they were read unconditionally,
 * which meant a caller could send `Origin: https://evil.com` together with
 * `X-Forwarded-Host: evil.com` and satisfy the check. Browsers cannot set
 * that header without a preflight the app does not answer, so this was not
 * browser-reachable — but any non-browser client, or the day CORS headers are
 * added, turns it into a real CSRF bypass on /api/logout, /api/orders and the
 * upload route. Trusting a forwarded header that the peer controls is the same
 * bug twice.
 */
export function isSameOrigin(request: Request, baseUrl: string): boolean {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;

  const origin = request.headers.get("origin");
  if (!origin) return true;

  const trustedProxy = isTrustedProxy();

  // Forwarded headers are comma-delimited lists; the client-facing entry is first.
  const forwardedHost = trustedProxy ? request.headers.get("x-forwarded-host") : null;
  const forwardedProto = trustedProxy ? request.headers.get("x-forwarded-proto") : null;

  const host = (forwardedHost ?? request.headers.get("host") ?? "").split(",")[0]?.trim();
  const proto = (
    forwardedProto ??
    (new URL(request.url).protocol === "https:" ? "https" : "http")
  )
    .split(",")[0]
    ?.trim();

  // No Host to anchor on (HTTP/1.0, or a fetch client that strips it): fall back
  // to the request URL rather than failing every such request closed.
  const anchored = host ? `${proto}://${host}` : new URL(request.url).origin;
  return origin === anchored || origin === baseUrl;
}
