import { prisma } from "@/lib/prisma";
import { hasPIIAccess } from "@/lib/org";
import { requireAdminPage } from "@/lib/guards";
import { listPassportBatches } from "@/lib/order-batches";
import BatchesClient from "./BatchesClient";

export default async function AdminBatchesPage() {
  const user = await requireAdminPage();

  // `recipientName` is the legal name on the passport. This page is a
  // pick-and-pack run that reads up to 500 orders at once, so the name column
  // is withheld below SUPERADMIN rather than rendered to every admin — the same
  // reason `exportBatchEmailsAction` drops it from the CSV.
  const canViewPII = hasPIIAccess(user.role);

  // Batches are their own page rather than a panel on /admin/orders: mass state
  // changes and recipient exports are a run, not a browse.
  const [batches, orders] = await Promise.all([
    listPassportBatches(),
    prisma.passportOrder.findMany({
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