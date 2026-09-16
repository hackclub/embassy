import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { isAirtableConfigured } from "@/lib/airtable";
import AdminOverviewClient from "./AdminOverviewClient";
import AirtableMirrorPanel from "./AirtableMirrorPanel";
import EmailQueuePanel from "./EmailQueuePanel";

export default async function AdminPage() {
  await getCurrentUserWithRole();

  const [
    orgCount,
    orderCount,
    organizerCount,
    userCount,
    recentOrders,
  ] = await Promise.all([
    prisma.org.count(),
    prisma.passportOrder.count(),
    prisma.user.count({ where: { role: { in: ["ORGANIZER", "ADMIN"] } } }),
    prisma.user.count(),
    prisma.passportOrder.findMany({
      orderBy: { createdAt: "desc" },
      take: 25,
      include: {
        org: { select: { name: true } },
        ysws: { select: { name: true } },
      },
    }),
  ]);

  const recentOrdersRows = recentOrders.map((o: typeof recentOrders[0]) => ({
    id: o.id,
    recipientName: o.recipientName,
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
