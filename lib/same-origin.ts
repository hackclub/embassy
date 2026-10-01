/**
 * Origin check for state-changing endpoints.
 *
 * Kept dependency-free and parameterised on `baseUrl` so it can be unit tested
 * without importing the auth or app-config modules — see the note on
 * mock.module being process-global in bun.
 */

/**
 * True when `request` may be trusted as having come from this app.
 *
 * `Origin` is absent on same-origin form posts and on non-browser clients, so
 * its absence is allowed through; the caller is responsible for pairing this
 * with a non-GET method and with the `sec-fetch-site` check below.
 *
 * The comparison anchors on the `Host` header rather than `request.url`:
 * Next.js rebuilds `request.url` from `AUTH_URL`, so behind a reverse proxy
 * (and on any dev box reached by an IP rather than a hostname) the two name
 * different origins, which fails honest requests closed.
 *
 * @param baseUrl The app's configured public origin, accepted as an alternative
 *   anchor when it differs from the host the browser actually addressed.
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

  // No Host header to anchor on (HTTP/1.0, or a fetch client that strips it):
  // fall back to the request URL rather than failing every such request closed.
  const anchored = host ? `${proto}://${host}` : new URL(request.url).origin;
  return origin === anchored || origin === baseUrl;
}
