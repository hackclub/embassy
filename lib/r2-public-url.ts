export function imagePublicBase(): string | null {
  const explicit = (process.env.R2_PUBLIC_URL ?? "").trim();
  if (explicit) return explicit.replace(/\/+$/, "");

  const origin = (process.env.AUTH_URL ?? "").trim();
  if (!origin) return null;
  return `${origin.replace(/\/+$/, "")}/api/images`;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "0.0.0.0", "[::1]", "::1"]);

const OWN_IMAGE_PATH = /^\/api\/images\//;

function hasSeparateCdn(): boolean {
  return Boolean((process.env.R2_PUBLIC_URL ?? "").trim());
}

/**
 * True when an image URL points at this deployment's own origin, where the
 * `/api/images` route serves it from R2.
 *
 * It has to be detected rather than assumed, because the optimizer resolves a
 * remote `src` with a server-side fetch to that same URL. When the URL is our
 * own origin that fetch is the server asking itself for a resource, which only
 * works if the deployment can reach its own public hostname - and inside the
 * cluster it cannot, so the optimizer fails and the image never loads.
 *
 * `R2_PUBLIC_URL` being set is what makes an image CDN-hosted rather than
 * self-hosted: that base is a separate host the optimizer can reach, so it
 * should still be optimized. Only the `AUTH_URL` fallback is our own app.
 *
 * `origin` is passed explicitly when the caller has the request's own origin,
 * which is authoritative behind a proxy where `AUTH_URL` can disagree with the
 * host a request actually arrived on.
 */
export function isSelfHostedImageUrl(
  url: string | null | undefined,
  origin?: string | null,
): boolean {
  if (!url) return false;
  if (OWN_IMAGE_PATH.test(url)) return true;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  if (origin === undefined) {
    // A separate CDN is reachable, so anything on it is fine to optimize.
    if (hasSeparateCdn()) return false;
    const base = imagePublicBase();
    if (!base) return false;
    try {
      return parsed.origin === new URL(base).origin;
    } catch {
      return false;
    }
  }

  try {
    return parsed.origin === new URL(origin ?? "").origin;
  } catch {
    return false;
  }
}

export function resolvePublicImageUrl(url: string | null | undefined): string | null | undefined {
  if (!url) return url;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (!LOOPBACK.has(parsed.hostname)) return url;

  const base = imagePublicBase();
  if (!base) return url;

  const key = parsed.pathname.replace(/^\/+/, "").replace(/^api\/images\/?/, "");
  return key ? `${base}/${key}` : url;
}
