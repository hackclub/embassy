import { auditLog, emailHash } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { conflict } from "./errors";
import type { AdminClaims } from "./types";

export interface ResolvedActor {
  userId: string | null;
}

export async function resolveActorUser(
  claims: AdminClaims,
): Promise<ResolvedActor> {
  if (claims.actor === "system") return { userId: null };
  if (claims.actorSlackId) {
    const bySlack = await prisma.user.findUnique({
      where: { slackId: claims.actorSlackId },
      select: { id: true },
    });
    if (bySlack) return { userId: bySlack.id };
  }
  const byEmail = await prisma.user.findFirst({
    where: { email: { equals: claims.actor, mode: "insensitive" } },
    select: { id: true },
  });
  return { userId: byEmail?.id ?? null };
}

export function assertNotSelf(
  actor: ResolvedActor,
  targetUserId: string,
  message: string,
): void {
  if (actor.userId !== null && actor.userId === targetUserId)
    throw conflict(message);
}

export interface AdminAuditEntry {
  entityType: string;
  entityId: string;
  action: string;
  before?: unknown;
  after?: Record<string, unknown>;
  description?: string;
}

export async function recordAdminAudit(
  claims: AdminClaims,
  actor: ResolvedActor,
  entry: AdminAuditEntry,
  tx?: Prisma.TransactionClient,
): Promise<void> {
  await auditLog(
    {
      entityType: entry.entityType,
      entityId: entry.entityId,
      action: entry.action,
      actor:
        actor.userId ??
        (claims.actor === "system" ? "system" : emailHash(claims.actor)),
      actorType: "API",
      beforeValue: entry.before,
      afterValue: {
        ...entry.after,
        via: "thesis",
        thesisKeyId: claims.keyId,
        thesisActorSlackId: claims.actorSlackId || null,
        thesisRole: claims.role,
      },
      description: entry.description,
    },
    tx,
  );
}
