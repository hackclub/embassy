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
