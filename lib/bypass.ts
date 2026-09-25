// Authentication bypass for local testing / preview deployments.
// Set ADMIN_BYPASS=true to make every admin page, dashboard and server
// action accessible without signing in. Never enable in production.

export const BYPASS_USER_ID = "cmu5z5we60000lbgqogqg2cxe";
export const BYPASS_USER = {
  id: BYPASS_USER_ID,
  name: "Dev Admin",
  email: "dev-admin@localhost",
  image: null,
} as const;

let warned = false;

export function isAuthBypassEnabled(): boolean {
  // Enforce this at the point of use too; startup validation is not a security boundary.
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

// Dev-only: ADMIN_BYPASS_ROLE=<PARTICIPANT|ORGANIZER|ADMIN|SUPERADMIN>
// overrides the synthetic bypass user's role so permission gates can be
// exercised without a real session. Defaults to SUPERADMIN.
export function bypassRole(): "PARTICIPANT" | "ORGANIZER" | "ADMIN" | "SUPERADMIN" {
  const raw = (process.env.ADMIN_BYPASS_ROLE ?? "").trim().toUpperCase();
  if (
    raw === "PARTICIPANT" ||
    raw === "ORGANIZER" ||
    raw === "ADMIN" ||
    raw === "SUPERADMIN"
  )
    return raw;
  return "SUPERADMIN";
}
