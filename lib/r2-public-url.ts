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
