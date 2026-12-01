import { requireSuperadminPage } from "@/lib/guards";
import { prisma } from "@/lib/prisma";
import { preferredName } from "@/lib/user-name";
import AdminActivityClient from "./ActivityClient";

export default async function AdminActivityPage() {
  await requireSuperadminPage();

  const logs = await prisma.auditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 500,
    select: {
      id: true,
      createdAt: true,
      action: true,
      entityType: true,
      entityId: true,
      actor: true,
      actorType: true,
      description: true,
      beforeValue: true,
      afterValue: true,
      ipAddress: true,
      userAgent: true,
      requestId: true,
    },
  });

  const actorIds = [...new Set(logs.map((l: (typeof logs)[number]) => l.actor))];
  const actors = await prisma.user.findMany({
    where: { id: { in: actorIds } },
    select: { id: true, displayName: true, name: true, email: true },
  });
  const nameById = new Map(
    actors.map((a: (typeof actors)[number]) => [
      a.id,
      preferredName(a, a.id),
    ]),
  );

  const eventRows = logs.map((l: (typeof logs)[number]) => ({
    id: l.id,
    createdAt: l.createdAt.toISOString(),
    action: l.action,
    entityType: l.entityType,
    entityId: l.entityId,
    actorId: l.actor,
    actorName: nameById.get(l.actor) ?? l.actor,
    actorType: l.actorType,
    description: l.description,
    beforeValue: l.beforeValue,
    afterValue: l.afterValue,
    ipAddress: l.ipAddress,
    userAgent: l.userAgent,
    requestId: l.requestId,
  }));

  return <AdminActivityClient initialEvents={eventRows} initialNow={new Date().toISOString()} />;
}
