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
  opts?: { allowWelcome?: boolean },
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
  // Auth helpers are never valid post-login destinations — bouncing back
  // onto them loops (/auth/signin re-triggers signIn, /api/auth/* re-enters
  // the Auth.js flow).
  if (canonical === "/auth" || canonical.startsWith("/auth/")) return fallback;
  // /welcome is blocked by default: ?next=/welcome re-asks the discovery
  // question forever. The sign-in page opts in via allowWelcome because
  // /welcome IS a legitimate first landing right after auth.
  if (!opts?.allowWelcome && canonical === "/welcome") return fallback;
  if (canonical.startsWith("/api/auth/")) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}
