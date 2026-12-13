import { forbidden } from "./errors";
import type { AdminClaims, AdminRole, HttpMethod } from "./types";

export type MinRole = "reviewer" | "admin" | "superadmin";

const roleRank: Record<MinRole, number> = {
  reviewer: 1,
  admin: 2,
  superadmin: 3,
};

export interface AuthorizationTarget {
  method: HttpMethod;
  minRole: MinRole;
  superadminOnly: boolean;
  systemOk: boolean;
}

// claims are the only input: embassy's own User.role never widens or narrows this
export function assertAuthorized(
  claims: AdminClaims,
  target: AuthorizationTarget,
): void {
  if (claims.pii && claims.role !== "superadmin") {
    throw forbidden("Personal data is only available to superadmins.");
  }
  if (claims.role === "system") {
    if (target.superadminOnly || target.minRole === "superadmin")
      throw forbidden("Only a superadmin can do that.");
    if (target.method === "GET" && target.systemOk) return;
    throw forbidden("The system role can only read.");
  }
  const required: MinRole = target.superadminOnly
    ? "superadmin"
    : target.minRole;
  if (roleRank[claims.role as MinRole] < roleRank[required]) {
    throw forbidden(
      required === "superadmin"
        ? "Only a superadmin can do that."
        : "This role cannot use that action.",
    );
  }
}

export function isSuperadmin(role: AdminRole): boolean {
  return role === "superadmin";
}
