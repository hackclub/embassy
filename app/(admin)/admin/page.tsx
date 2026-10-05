import { prisma } from "@/lib/prisma";
import { requireAdminPage } from "@/lib/guards";
import { hasPIIAccess, orgScopeForActor, orgScopeWhere } from "@/lib/org";
import { isAirtableConfigured } from "@/lib/airtable";
import AdminOverviewClient from "./AdminOverviewClient";
import AirtableMirrorPanel from "./AirtableMirrorPanel";
import EmailQueuePanel from "./EmailQueuePanel";

export default async function AdminPage() {
  const user = await requireAdminPage();

  const canViewPII = hasPIIAccess(user.role);
  const scope = await orgScopeForActor(user);

  const [
    orgCount,
    orderCount,
    organizerCount,
    userCount,
    recentOrders,
  ] = await Promise.all([
    prisma.org.count(),
    prisma.passportOrder.count({ where: orgScopeWhere(scope) }),
    prisma.user.count({ where: { role: { in: ["ORGANIZER", "ADMIN"] } } }),
    prisma.user.count(),
    prisma.passportOrder.findMany({
      where: orgScopeWhere(scope),
      orderBy: { createdAt: "desc" },
      take: 25,
      select: {
        id: true,
        ...(canViewPII ? { recipientName: true } : { recipientName: false }),
        currentState: true,
        createdAt: true,
        org: { select: { name: true } },
        ysws: { select: { name: true } },
      },
    }),
  ]);

  const recentOrdersRows = recentOrders.map((o) => ({
    id: o.id,
    recipientName: o.recipientName ?? null,
    org: { name: o.org.name },
    ysws: o.ysws ? { name: o.ysws.name } : null,
    currentState: o.currentState,
    createdAt: o.createdAt.toISOString(),
  }));

  return (
    <div className="space-y-6">
      <AdminOverviewClient
        stats={{ orgCount, orderCount, organizerCount, userCount }}
        recentOrders={recentOrdersRows}
      />
      <div className="space-y-4">
        <AirtableMirrorPanel configured={isAirtableConfigured()} />
        <EmailQueuePanel />
      </div>
    </div>
  );
}
