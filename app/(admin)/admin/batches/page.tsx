import { prisma } from "@/lib/prisma";
import { hasPIIAccess } from "@/lib/org";
import { requireAdminPage } from "@/lib/guards";
import { listPassportBatches, orgScopeFor } from "@/lib/order-batches";
import BatchesClient from "./BatchesClient";

export default async function AdminBatchesPage() {
  const user = await requireAdminPage();

  const canViewPII = hasPIIAccess(user.role);

  const scope = await orgScopeFor(user);
  const orgFilter = scope === null ? {} : { orgId: { in: [...scope] } };

  const [batches, orders] = await Promise.all([
    listPassportBatches(scope),
    prisma.passportOrder.findMany({
      where: orgFilter,
      orderBy: { createdAt: "desc" },
      take: 500,
      select: {
        id: true,
        ...(canViewPII ? { recipientName: true } : { recipientName: false }),
        recipientEmail: true,
        currentState: true,
        createdAt: true,
      },
    }),
  ]);

  return (
    <BatchesClient
      isSuperadmin={canViewPII}
      batches={batches}
      orders={orders.map((o) => ({
        id: o.id,
        recipientName: o.recipientName ?? null,
        recipientEmail: o.recipientEmail,
        currentState: o.currentState,
        createdAt: o.createdAt.toISOString(),
      }))}
    />
  );
}