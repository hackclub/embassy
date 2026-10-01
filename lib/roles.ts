import type { Role } from "../generated/prisma/client";

export type { Role };
export type OrgRole = "OWNER" | "ORGANIZER";

export const ROLE_LABEL: Record<Role, string> = {
  PARTICIPANT: "Participant",
  ORGANIZER: "Organizer",
  ADMIN: "Admin",
  SUPERADMIN: "Superadmin",
};