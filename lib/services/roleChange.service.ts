import { auditLog } from "@/lib/audit";
import { hasRole, isSuperadminEmail } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { withAuditExtra, type ServiceActor } from "@/lib/services/serviceActor";
import type { Role } from "@/generated/prisma/client";

export type RoleChangeErrorKind = "conflict" | "notFound";

export class RoleChangeError extends Error {
  constructor(
    message: string,
    readonly kind: RoleChangeErrorKind,
  ) {
    super(message);
  }
}

export interface RoleChangeResult {
  userId: string;
  email: string | null;
  previousRole: Role;
  role: Role;
}

export type RoleTarget = { id: string } | { email: string };

export async function changeUserRole(input: {
  actor: ServiceActor;
  actorEmail: string | null;
  target: RoleTarget;
  role: Role;
}): Promise<RoleChangeResult> {
  const target = await prisma.user.findUnique({
    where:
      "id" in input.target
        ? { id: input.target.id }
        : { email: input.target.email.toLowerCase() },
  });
  if (!target) {
    throw new RoleChangeError(
      "email" in input.target
        ? "No account found with that email."
        : "No account found with that id.",
      "notFound",
    );
  }

  const newRole = input.role;
  const previousRole = target.role;

  if (
    previousRole === "SUPERADMIN" &&
    newRole !== "SUPERADMIN" &&
    !isSuperadminEmail(target.email)
  ) {
    const otherSupers = await prisma.user.count({
      where: { role: "SUPERADMIN", id: { not: target.id } },
    });
    if (otherSupers === 0 && !isSuperadminEmail(input.actorEmail)) {
      throw new RoleChangeError(
        "This is the last superadmin. Promote another account first so admin access isn't lost.",
        "conflict",
      );
    }
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { id: target.id },
      data: { role: newRole },
    }),
    ...(hasRole(newRole, "ORGANIZER")
      ? []
      : [
          prisma.organizerYSWSMembership.deleteMany({
            where: { userId: target.id },
          }),
        ]),
  ]);

  await auditLog({
    entityType: "User",
    entityId: target.id,
    action: "ROLE_CHANGED",
    actor: input.actor.auditActor,
    actorType: input.actor.actorType,
    beforeValue: { role: previousRole },
    afterValue: withAuditExtra(input.actor, { role: newRole }),
    description: `Role changed: ${previousRole} → ${newRole} for ${target.email ?? target.id}`,
  });

  return {
    userId: target.id,
    email: target.email,
    previousRole,
    role: newRole,
  };
}
