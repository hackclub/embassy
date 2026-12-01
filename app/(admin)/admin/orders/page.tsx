import { requireAdminPage } from "@/lib/guards";
import { hasPIIAccess, orgScopeForActor, orgScopeWhere } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import AdminOrdersClient from "./OrdersClient";

export default async function AdminOrdersPage() {
  const user = await requireAdminPage();

  const canViewPII = hasPIIAccess(user.role);
  const scope = await orgScopeForActor(user);

  const [orders, yswses] = await Promise.all([
    prisma.passportOrder.findMany({
      where: orgScopeWhere(scope),
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        ...(canViewPII ? { recipientName: true } : { recipientName: false }),
        recipientEmail: true,
        currentState: true,
        status: true,
        createdAt: true,
        org: { select: { name: true } },
        ysws: { select: { name: true, id: true } },
      },
    }),
    prisma.ySWS.findMany({
      where: scope === null ? undefined : { orgId: { in: scope } },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  const orderRows = orders.map((o) => ({
    id: o.id,
    recipientName: o.recipientName ?? null,
    recipientEmail: o.recipientEmail,
    currentState: o.currentState,
    status: o.status,
    createdAt: o.createdAt.toISOString(),
    org: { name: o.org.name },
    ysws: o.ysws ? { id: o.ysws.id, name: o.ysws.name } : null,
  }));

  return (
    <AdminOrdersClient
      initialOrders={orderRows}
      initialYswses={yswses}
      canViewPII={canViewPII}
      initialNow={new Date().toISOString()}
    />
  );
}