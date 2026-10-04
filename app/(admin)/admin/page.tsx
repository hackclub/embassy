import { prisma } from "@/lib/prisma";
import { requireAdminPage } from "@/lib/guards";
import { hasPIIAccess } from "@/lib/org";
import { isAirtableConfigured } from "@/lib/airtable";
import AdminOverviewClient from "./AdminOverviewClient";
import AirtableMirrorPanel from "./AirtableMirrorPanel";
import EmailQueuePanel from "./EmailQueuePanel";

export default async function AdminPage() {
  // Was `await getCurrentUserWithRole();` with the result discarded, so the page ran
  // its queries and serialised stats/recentOrders into the RSC payload for any
  // signed-in participant. The layout's role check is not a security boundary.
  const user = await requireAdminPage();

  // `recipientName` is the legal name on the passport — SUPERADMIN only.
  const canViewPII = hasPIIAccess(user.role);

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
      // `select`, not `include`: `include` pulls every PassportOrder column,
      // including `recipientToken`/`recipientTokenHash`, into memory for a list
      // that renders four fields.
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
