import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { summarizeQueue } from "@/lib/services/fulfillment.service";
import FulfillmentQueueClient from "./FulfillmentQueueClient";

export default async function AdminShopFulfillmentPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; item?: string; q?: string }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user || !hasRole(user.role, "ADMIN")) redirect("/admin");

  const [orders, params] = await Promise.all([
    prisma.shopOrder.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            // HCA-verified address claims, NOT a confirmed shipping address for
            // this prize. Surfaced in the drawer behind a visible caveat until
            // shop orders capture their own delivery address.
            addressLine1: true,
            addressLine2: true,
            addressCity: true,
            addressState: true,
            addressPostal: true,
            addressCountry: true,
          },
        },
        item: {
          select: {
            id: true,
            name: true,
            price: true,
            category: true,
            imageUrl: true,
          },
        },
        fulfilledBy: { select: { id: true, name: true, email: true } },
        cancelledBy: { select: { id: true, name: true, email: true } },
      },
    }),
    searchParams,
  ]);

  const summary = summarizeQueue(orders);

  return (
    <FulfillmentQueueClient
      isSuperadmin={hasRole(user.role, "SUPERADMIN")}
      initialFilters={{
        status: params.status,
        item: params.item,
        q: params.q,
      }}
      summary={{
        ...summary,
        oldestPendingAt: summary.oldestPendingAt?.toISOString() ?? null,
      }}
      orders={orders.map((o) => ({
        id: o.id,
        quantity: o.quantity,
        creditsSpent: o.creditsSpent,
        status: o.status,
        note: o.note,
        fulfillmentNote: o.fulfillmentNote,
        createdAt: o.createdAt.toISOString(),
        fulfilledAt: o.fulfilledAt?.toISOString() ?? null,
        cancelledAt: o.cancelledAt?.toISOString() ?? null,
        user: o.user,
        item: o.item,
        fulfilledBy: o.fulfilledBy,
        cancelledBy: o.cancelledBy,
      }))}
    />
  );
}
