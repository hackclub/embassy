import type { Role } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  changeUserRole,
  RoleChangeError,
} from "@/lib/services/roleChange.service";
import { defineModule, defineRoute, type AdminContext } from "../../module";
import { personSelect, serializePeople } from "../../person";
import { apiServiceActor } from "../../serviceActor";
import { ok } from "../../types";
import { fields } from "../../validation";
import { peopleById } from "../shared/people";
import { apiErrorFor } from "../shared/serviceErrors";

const roleValues = ["participant", "organizer", "admin", "superadmin"] as const;
type RoleValue = (typeof roleValues)[number];

const toDbRole = (role: RoleValue) => role.toUpperCase() as Role;

async function loadMembers(pii: boolean, onlyId?: string) {
  const rows = await prisma.user.findMany({
    where: onlyId ? { id: onlyId } : { role: { not: "PARTICIPANT" } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { ...personSelect(pii), role: true },
  });
  const people = await serializePeople(rows, { pii });
  const grants = await prisma.auditLog.findMany({
    where: {
      entityType: "User",
      action: "ROLE_CHANGED",
      entityId: { in: rows.map((row) => row.id) },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { entityId: true, actor: true, createdAt: true },
  });
  const latestGrant = new Map<string, (typeof grants)[number]>();
  for (const grant of grants) {
    if (!latestGrant.has(grant.entityId))
      latestGrant.set(grant.entityId, grant);
  }
  const grantors = await peopleById(
    [...latestGrant.values()].map((grant) => grant.actor),
    pii,
  );
  return rows.map((row, index) => {
    const grant = latestGrant.get(row.id);
    return {
      ...people[index]!,
      role: row.role.toLowerCase(),
      granted_by: grant ? (grantors.get(grant.actor) ?? null) : null,
      granted_at: grant ? grant.createdAt.toISOString() : null,
    };
  });
}

async function setRole(context: AdminContext, role: RoleValue) {
  const actor = await apiServiceActor(context);
  const userId = context.params.id as string;
  try {
    await changeUserRole({
      actor,
      actorEmail: context.claims.actor,
      target: { id: userId },
      role: toDbRole(role),
    });
  } catch (error) {
    if (error instanceof RoleChangeError) {
      throw apiErrorFor(error.kind, error.message);
    }
    throw error;
  }
  const [member] = await loadMembers(context.claims.pii, userId);
  return ok({ member });
}

export const teamModule = defineModule({
  key: "team",
  actions: ["list", "set_role", "remove"],
  superadminActions: ["list", "set_role", "remove"],
  routes: [
    defineRoute({
      method: "GET",
      pattern: "/team",
      action: "list",
      minRole: "superadmin",
      handler: async ({ claims }) =>
        ok({ members: await loadMembers(claims.pii), roles: [...roleValues] }),
    }),
    defineRoute({
      method: "PUT",
      pattern: "/team/:id",
      action: "set_role",
      minRole: "superadmin",
      body: { role: fields.oneOf(roleValues) },
      handler: async (context) => setRole(context, context.body.role),
    }),
    defineRoute({
      method: "DELETE",
      pattern: "/team/:id",
      action: "remove",
      minRole: "superadmin",
      handler: async (context) => setRole(context, "participant"),
    }),
  ],
});
