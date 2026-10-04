/**
 * Same-origin redirect targets for `?next=` params.
 *
 * Resolved through the URL parser rather than string-prefixed, because browsers
 * treat `\` as `/` for special schemes: a plain `!raw.startsWith("//")` check lets
 * `/\evil.com` through and `Location: /\evil.com` then navigates to
 * https://evil.com/. Comparing the parsed origin is the check that cannot be
 * defeated by an encoding or separator trick. Shared by /welcome and the OAuth
 * popup-close page, which both feed the result to a redirect.
 */

/** Parse-only base. The sentinel origin is what a same-site path must match. */
const SAME_ORIGIN_SENTINEL = "https://embassy.invalid";

export function safeNext(
  raw: string | null | undefined,
  fallback = "/me",
): string {
  if (!raw) return fallback;
  // Cheap rejects first, so the parser only ever sees plausible candidates.
  if (!raw.startsWith("/") || raw.startsWith("//")) return fallback;
  let url: URL;
  try {
    url = new URL(raw, SAME_ORIGIN_SENTINEL);
  } catch {
    return fallback;
  }
  if (url.origin !== SAME_ORIGIN_SENTINEL) return fallback;
  // Never bounce back onto /welcome: that would re-ask the question forever.
  if (url.pathname === "/welcome") return fallback;
  // Re-emit the parsed form so `\` and dot segments are already normalised.
  return `${url.pathname}${url.search}${url.hash}`;
}
