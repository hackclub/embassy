const SAME_ORIGIN_SENTINEL = "https://embassy.invalid";

function decodePathname(pathname: string): string | null {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return null;
  }
}

// Re-encode a decoded, single-slash-normalised path so the value handed back to
// the browser cannot carry a protocol-relative `//` or a dot segment.
function encodePath(pathname: string): string {
  return encodeURIComponent(pathname).replace(/%2F/gi, "/");
}

export function safeNext(
  input: string | null | undefined,
  fallback = "/me",
  opts?: { allowWelcome?: boolean; origin?: string },
): string {
  if (!input) return fallback;
  // auth.js hands our sign-in page an absolute callbackUrl
  const raw =
    opts?.origin && input.startsWith(`${opts.origin}/`) ? input.slice(opts.origin.length) : input;
  if (!raw.startsWith("/") || raw.startsWith("//")) return fallback;
  let url: URL;
  try {
    url = new URL(raw, SAME_ORIGIN_SENTINEL);
  } catch {
    return fallback;
  }
  if (url.origin !== SAME_ORIGIN_SENTINEL) return fallback;
  const decoded = decodePathname(url.pathname);
  if (decoded === null) return fallback;
  // Collapsing runs of slashes neutralises dot segments that the URL parser
  // turns into a leading `//` (e.g. `/.//evil.com`), which would otherwise
  // escape to another origin once the value is used as an href.
  const canonical = decoded.replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/";
  if (canonical === "/auth" || canonical.startsWith("/auth/")) return fallback;
  if (!opts?.allowWelcome && canonical === "/welcome") return fallback;
  if (canonical.startsWith("/api/auth/")) return fallback;
  return `${encodePath(canonical)}${url.search}${url.hash}`;
}
