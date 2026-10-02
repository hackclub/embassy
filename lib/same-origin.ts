// Dependency-free and parameterised on `baseUrl` so it stays unit testable
// without importing auth or app config (mock.module is process-global in bun).

/**
 * True when `request` may be trusted as having come from this app.
 *
 * `Origin` is absent on same-origin form posts and non-browser clients, so its
 * absence passes; callers must pair this with a non-GET method and the
 * `sec-fetch-site` check.
 *
 * Anchors on `Host`, not `request.url`: Next.js rebuilds `request.url` from
 * `AUTH_URL`, so behind a proxy the two name different origins.
 */
export function isSameOrigin(request: Request, baseUrl: string): boolean {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;

  const origin = request.headers.get("origin");
  if (!origin) return true;

  // Forwarded headers are comma-delimited lists; the client-facing entry is first.
  const host = (
    request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? ""
  )
    .split(",")[0]
    ?.trim();
  const proto = (
    request.headers.get("x-forwarded-proto") ??
    (new URL(request.url).protocol === "https:" ? "https" : "http")
  )
    .split(",")[0]
    ?.trim();

  // No Host to anchor on (HTTP/1.0, or a fetch client that strips it): fall back
  // to the request URL rather than failing every such request closed.
  const anchored = host ? `${proto}://${host}` : new URL(request.url).origin;
  return origin === anchored || origin === baseUrl;
}
