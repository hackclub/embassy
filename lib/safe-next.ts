const SAME_ORIGIN_SENTINEL = "https://embassy.invalid";

function decodePathname(pathname: string): string | null {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return null;
  }
}

export function safeNext(
  raw: string | null | undefined,
  fallback = "/me",
): string {
  if (!raw) return fallback;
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
  const canonical = decoded.replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/";
  if (canonical === "/welcome") return fallback;
  if (canonical.startsWith("/api/auth/")) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}
