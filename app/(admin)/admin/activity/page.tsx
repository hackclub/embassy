import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { redirect } from "next/navigation";
import AdminActivityClient from "./ActivityClient";

export default async function AdminActivityPage() {
  const user = await getCurrentUserWithRole();

  if (!user || !hasRole(user.role, "SUPERADMIN")) {
    redirect("/admin");
  }

  const logs = await prisma.auditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 500,
    // Without a select, all 500 rows carried `beforeValue` and `afterValue`
    // JSON blobs across the wire and into hydration. Only the nine fields
    // mapped into AuditRow below are ever rendered.
    select: {
      id: true,
      createdAt: true,
      action: true,
      entityType: true,
      entityId: true,
      actor: true,
      actorType: true,
      description: true,
    },
  });

  const actorIds = [...new Set(logs.map((l: (typeof logs)[number]) => l.actor))];
  const actors = await prisma.user.findMany({
    where: { id: { in: actorIds } },
    select: { id: true, name: true, email: true },
  });
  const nameById = new Map(
    actors.map((a: (typeof actors)[number]) => [a.id, a.name ?? a.email ?? a.id]),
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
  }));

  return <AdminActivityClient initialEvents={eventRows} />;
}
