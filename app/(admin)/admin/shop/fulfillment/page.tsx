import { prisma } from "@/lib/prisma";
import { hasPIIAccess } from "@/lib/org";
import { requireAdminPage } from "@/lib/guards";
import { decryptPIIFields } from "@/lib/encryption";
import { summarizeQueue } from "@/lib/services/fulfillment.service";
import FulfillmentQueueClient from "./FulfillmentQueueClient";

export default async function AdminShopFulfillmentPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; item?: string; q?: string }>;
}) {
  const user = await requireAdminPage();

  const canViewPII = hasPIIAccess(user.role);

  const [orders, params] = await Promise.all([
    prisma.shopOrder.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        user: {
          select: {
            id: true,
            displayName: true,
            ...(canViewPII ? { name: true } : { name: false }),
            email: true,
            ...(canViewPII
              ? {
                  addressLine1: true,
                  addressLine2: true,
                  addressCity: true,
                  addressState: true,
                  addressPostal: true,
                  addressCountry: true,
                }
              : {
                  addressLine1: false,
                  addressLine2: false,
                  addressCity: false,
                  addressState: false,
                  addressPostal: false,
                  addressCountry: false,
                }),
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
        fulfilledBy: {
          select: { id: true, displayName: true, name: true, email: true },
        },
        cancelledBy: {
          select: { id: true, displayName: true, name: true, email: true },
        },
      },
    }),
    searchParams,
  ]);

  const summary = summarizeQueue(orders);

  const userForOrder = async (o: (typeof orders)[number]) => {
    if (!o.user) return null;
    const user = await decryptPIIFields(o.user, [
      "addressLine1",
      "addressLine2",
      "addressCity",
      "addressState",
      "addressPostal",
      "addressCountry",
    ]);
    return {
      id: user.id,
      displayName: user.displayName ?? null,
      name: user.name ?? null,
      email: user.email,
      addressLine1: user.addressLine1 ?? null,
      addressLine2: user.addressLine2 ?? null,
      addressCity: user.addressCity ?? null,
      addressState: user.addressState ?? null,
      addressPostal: user.addressPostal ?? null,
      addressCountry: user.addressCountry ?? null,
    } as const;
  };
  const usersByOrder = new Map(
    (await Promise.all(orders.map(async (o) => [o.id, await userForOrder(o)] as const))).map(
      ([id, user]) => [id, user],
    ),
  );

  return (
    <FulfillmentQueueClient
      isSuperadmin={canViewPII}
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
        user: usersByOrder.get(o.id) ?? null,
        item: o.item,
        fulfilledBy: o.fulfilledBy,
        cancelledBy: o.cancelledBy,
      }))}
    />
  );
}
