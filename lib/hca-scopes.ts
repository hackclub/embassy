export const hcaBaseScopes =
  "openid profile email name slack_id verification_status";

export const hcaExtraScopes = "phone address birthdate";

function splitScopes(raw: string): string[] {
  return raw.split(/\s+/).filter(Boolean);
}

function joinUnique(scopes: string[]): string {
  return [...new Set(scopes)].join(" ");
}

export function resolveHcaBaseScopes(override: string | undefined): string {
  const parts = splitScopes((override ?? "").trim());
  if (parts.length === 0) return hcaBaseScopes;
  // openid is required, so keep it even if a deployment omits it.
  if (!parts.includes("openid")) parts.unshift("openid");
  return joinUnique(parts);
}

export function resolveHcaExtendedScopes(override: string | undefined): string {
  return joinUnique([
    ...splitScopes(resolveHcaBaseScopes(override)),
    ...splitScopes(hcaExtraScopes)
  ]);
}

export function safeRedirectPath(value: unknown, fallback = "/me"): string {
  if (typeof value !== "string") return fallback;
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  if (value.includes("\\") || /[\r\n]/.test(value)) return fallback;
  return value;
}

export const hcaFetchedParam = "hca";
const hcaFetchedValue = "fetched";

// not new URL(): it would normalise an already-checked "/.//host" into "//host"
export function markHcaFetched(path: string): string {
  const hashAt = path.indexOf("#");
  const beforeHash = hashAt === -1 ? path : path.slice(0, hashAt);
  const hash = hashAt === -1 ? "" : path.slice(hashAt);
  const queryAt = beforeHash.indexOf("?");
  const pathname = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt);
  const params = new URLSearchParams(queryAt === -1 ? "" : beforeHash.slice(queryAt + 1));
  params.set(hcaFetchedParam, hcaFetchedValue);
  return `${pathname}?${params}${hash}`;
}

export function wasHcaFetched(value: string | null | undefined): boolean {
  return value === hcaFetchedValue;
}

export function hcaAddressPortalUrl(returnTo: string): string {
  const url = new URL("https://auth.hackclub.com/portal/address");
  url.searchParams.set("return_to", returnTo);
  return url.toString();
}
