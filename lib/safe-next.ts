const SAME_ORIGIN_SENTINEL = "https://embassy.invalid";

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
  if (url.pathname === "/welcome") return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}
