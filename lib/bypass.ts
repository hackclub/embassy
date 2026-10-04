// Local/preview auth bypass only — never in production.

export const BYPASS_USER_ID = "cmu5z5we60000lbgqogqg2cxe";
export const BYPASS_USER = {
  id: BYPASS_USER_ID,
  name: "Dev Admin",
  email: "dev-admin@localhost",
  image: null,
} as const;

let warned = false;

export function isAuthBypassEnabled(): boolean {
  if (process.env.NODE_ENV === "production") return false;
  const value = (process.env.ADMIN_BYPASS ?? "").trim().toLowerCase();
  const enabled = value === "true" || value === "1" || value === "yes";
  if (enabled && !warned) {
    warned = true;
    console.warn(
      "[ADMIN_BYPASS] Authentication bypass is ACTIVE — admin pages, dashboard and actions are open without login. Never enable this in production."
    );
  }
  return enabled;
}

export function isBypassUser(userId: string): boolean {
  return isAuthBypassEnabled() && userId === BYPASS_USER_ID;
}

/**
 * Role granted to the bypass identity.
 *
 * Defaults to PARTICIPANT rather than SUPERADMIN. The permissive case used to
 * be the default case, so flipping ADMIN_BYPASS on anywhere gave the highest
 * role in the app; now reaching an admin surface under the bypass requires an
 * explicit second opt-in. Paired with the loopback AUTH_URL check in
 * lib/org.ts, a staging box is no longer one header away from full admin.
 */
export function bypassRole(): "PARTICIPANT" | "ORGANIZER" | "ADMIN" | "SUPERADMIN" {
  const raw = (process.env.ADMIN_BYPASS_ROLE ?? "").trim().toUpperCase();
  if (
    raw === "PARTICIPANT" ||
    raw === "ORGANIZER" ||
    raw === "ADMIN" ||
    raw === "SUPERADMIN"
  )
    return raw;
  // Default to the least privilege. The permissive case used to be the default
  // case, so merely enabling ADMIN_BYPASS granted the highest role in the app.
  return "PARTICIPANT";
}
