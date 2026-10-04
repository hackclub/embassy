import { redirect } from "next/navigation";
import { getCurrentUserWithRole, hasRole, type Role } from "@/lib/org";

/**
 * Page-level authorisation guards.
 *
 * Every admin page used to open with a hand-written pair:
 *
 * ```ts
 * const user = await getCurrentUserWithRole();
 * if (!user || !hasRole(user.role, "ADMIN")) redirect("/admin");
 * ```
 *
 * which works, but only if the author remembers it. Two pages did not:
 * `app/(admin)/admin/page.tsx` discarded the result of `getCurrentUserWithRole()`
 * without testing it, and `app/(admin)/admin/raffle/page.tsx` had no check at
 * all. Both therefore ran their queries and serialised their props into the RSC
 * payload for any signed-in participant.
 *
 * That gap was not a mistake in one file -- it was a missing enforcement point.
 * Next.js is explicit that a layout is not a security boundary
 * (`node_modules/next/dist/docs/01-app/02-guides/authentication.md`): "a layout
 * that hides or swaps them does not stop them from running or from appearing in
 * the RSC Payload". So the check has to live with the data access, and it has to
 * be hard to omit. These helpers are that point: one call, uniform behaviour,
 * and a redirect rather than a rendered card so a denied page cannot emit a
 * response body at all.
 */

/** Where an unauthorised admin page sends the caller. */
const ADMIN_HOME = "/admin";

/**
 * Require at least `minRole`, redirecting otherwise.
 *
 * Returns the role-bearing user so callers do not have to fetch it twice.
 */
export async function requireRole(minRole: Role): Promise<
  NonNullable<Awaited<ReturnType<typeof getCurrentUserWithRole>>>
> {
  const user = await getCurrentUserWithRole();
  if (!user || !hasRole(user.role, minRole)) {
    redirect(ADMIN_HOME);
  }
  // `redirect` is typed as `never`, but Next's redirect can throw in ways the
  // type does not model, so re-assert rather than returning a nullable user.
  return user;
}

/** Require ADMIN or above. The gate every `app/(admin)/admin/**` page wants. */
export async function requireAdminPage() {
  return requireRole("ADMIN");
}

/** Require SUPERADMIN. For role management and the audit trail. */
export async function requireSuperadminPage() {
  return requireRole("SUPERADMIN");
}