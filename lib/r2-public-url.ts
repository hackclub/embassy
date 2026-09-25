/**
 * Where uploaded images are publicly readable.
 *
 * The bucket has no public r2.dev domain — /api/images streams objects itself —
 * so the public base is the app's own origin, not the S3 endpoint. That origin
 * already lives in AUTH_URL, which startup validation requires to be https in
 * production.
 *
 * Deriving it here rather than making R2_PUBLIC_URL the single source is
 * deliberate: a hand-maintained copy of the app's own origin silently drifts,
 * and the failure is invisible — uploads succeed, every image 404s for whoever
 * isn't on localhost. Set R2_PUBLIC_URL only to override, e.g. if the bucket
 * later gets a public domain of its own.
 *
 * Kept dependency-free (no AWS SDK) so the proxy/CSP layer can use it too.
 */
export function imagePublicBase(): string | null {
  const explicit = (process.env.R2_PUBLIC_URL ?? "").trim();
  if (explicit) return explicit.replace(/\/+$/, "");

  const origin = (process.env.AUTH_URL ?? "").trim();
  if (!origin) return null;
  return `${origin.replace(/\/+$/, "")}/api/images`;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "0.0.0.0", "[::1]", "::1"]);

/**
 * Re-point a stored image URL at the current public base, if it needs it.
 *
 * Uploaded URLs bake in whatever origin existed at upload time, so they go stale
 * the moment the app moves (localhost -> production) and nothing rewrites them.
 * The result is a ship whose thumbnail only resolves on the machine that made
 * it — and for Ari, which fetches from elsewhere, it is simply a 404.
 *
 * Deliberately narrow: only loopback origins are rewritten. A non-loopback URL
 * is either already correct or deliberately hosted elsewhere (R2_PUBLIC_URL
 * pointed at a public domain), and rewriting those would break working images.
 * Unparseable or non-loopback URLs are returned untouched.
 */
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

  // Keep the object key, drop the stale origin. The key is whatever follows
  // "/api/images", which is the path this app's own proxy serves.
  const key = parsed.pathname.replace(/^\/+/, "").replace(/^api\/images\/?/, "");
  return key ? `${base}/${key}` : url;
}
