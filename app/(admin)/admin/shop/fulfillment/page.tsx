import { prisma } from "@/lib/prisma";
import { hasPIIAccess } from "@/lib/org";
import { requireAdminPage } from "@/lib/guards";
import { decryptPIIFields } from "@/lib/encryption";
import { resolveInternalCost } from "@/lib/shop-cost";
import { regionForCountry } from "@/lib/shop-regions";
import { summarizeQueue } from "@/lib/services/fulfillment.service";
import { listExportableGrants } from "@/lib/services/grant-export.service";
import { nameSelectFor, slackNamesFor, viewerName } from "@/lib/viewerNames";
import {
  orderQueue,
  parseQueue,
  queueNames,
  type QueueName,
} from "@/lib/shop-queue";
import FulfillmentQueueClient from "./FulfillmentQueueClient";
import GrantExportPanel from "./grant-export-panel";
import QueueTabs from "./queue-tabs";

export default async function AdminShopFulfillmentPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    item?: string;
    q?: string;
    queue?: string;
  }>;
}) {
  const user = await requireAdminPage();

  const canViewPII = hasPIIAccess(user.role);

  const [allOrders, params] = await Promise.all([
    prisma.shopOrder.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        user: {
          select: {
            id: true,
            ...nameSelectFor(canViewPII),
            email: true,
            ...(canViewPII
              ? {
                  addressLine1: true,
                  addressLine2: true,
                  addressCity: true,
                  addressState: true,
                  addressPostal: true,
                  addressCountry: true,
                  phoneNumber: true,
                }
              : {
                  addressLine1: false,
                  addressLine2: false,
                  addressCity: false,
                  addressState: false,
                  addressPostal: false,
                  addressCountry: false,
                  phoneNumber: false,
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
            costCents: true,
            sourcingUrl: true,
            sourcingNotes: true,
            separateQueue: true,
            grantAmountCents: true,
            regionPrices: { select: { region: true, costCents: true } },
          },
        },
        fulfilledBy: {
          select: { id: true, ...nameSelectFor(canViewPII) },
        },
        cancelledBy: {
          select: { id: true, ...nameSelectFor(canViewPII) },
        },
      },
    }),
    searchParams,
  ]);

  const queue = parseQueue(params.queue);
  const orders = allOrders.filter((order) => orderQueue(order) === queue);
  const pendingCounts = Object.fromEntries(
    queueNames.map((name) => [
      name,
      allOrders.filter(
        (order) => order.status === "PENDING" && orderQueue(order) === name,
      ).length,
    ]),
  ) as Record<QueueName, number>;
  const grantRows =
    queue === "grants" && canViewPII ? await listExportableGrants() : [];
  const summary = summarizeQueue(orders);

  const slackNames = await slackNamesFor(
    orders.flatMap((o) => [
      o.user?.slackId,
      o.fulfilledBy?.slackId,
      o.cancelledBy?.slackId,
    ]),
  );
  const staffFor = (staff: (typeof orders)[number]["fulfilledBy"]) =>
    staff
      ? {
          id: staff.id,
          label: viewerName(staff, slackNames, canViewPII, "an admin"),
        }
      : null;

  const userForOrder = async (o: (typeof orders)[number]) => {
    if (!o.user) return null;
    const user = await decryptPIIFields(o.user, [
      "addressLine1",
      "addressLine2",
      "addressCity",
      "addressState",
      "addressPostal",
      "addressCountry",
      "phoneNumber",
    ]);
    return {
      id: user.id,
      label: viewerName(user, slackNames, canViewPII),
      name: user.name ?? null,
      email: user.email,
      addressLine1: user.addressLine1 ?? null,
      addressLine2: user.addressLine2 ?? null,
      addressCity: user.addressCity ?? null,
      addressState: user.addressState ?? null,
      addressPostal: user.addressPostal ?? null,
      addressCountry: user.addressCountry ?? null,
      phoneNumber: user.phoneNumber ?? null,
    } as const;
  };
  const usersByOrder = new Map(
    (
      await Promise.all(
        orders.map(async (o) => [o.id, await userForOrder(o)] as const),
      )
    ).map(([id, user]) => [id, user]),
  );

  const internalCostFor = (o: (typeof orders)[number]) => {
    if (o.unitCostCents !== null) return o.unitCostCents;
    const region = regionForCountry(usersByOrder.get(o.id)?.addressCountry);
    return resolveInternalCost(o.item, o.item.regionPrices, region);
  };

  return (
    <>
      <QueueTabs queue={queue} pendingCounts={pendingCounts} />
      <FulfillmentQueueClient
        queue={queue}
        grantPanel={
          queue === "grants" ? (
            <GrantExportPanel rows={grantRows} canExport={canViewPII} />
          ) : undefined
        }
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
          internalCostCents: internalCostFor(o),
          sourcingUrl: o.item.sourcingUrl,
          sourcingNotes: o.item.sourcingNotes,
          fulfillmentMethod: o.fulfillmentMethod,
          actualCostCents: o.actualCostCents,
          fallbackGrantCents: o.fallbackGrantCents,
          fallbackGrantReason: o.fallbackGrantReason,
          itemGrantCents: o.item.grantAmountCents,
          user: usersByOrder.get(o.id) ?? null,
          item: {
            id: o.item.id,
            name: o.item.name,
            price: o.item.price,
            category: o.item.category,
            imageUrl: o.item.imageUrl,
          },
          fulfilledBy: staffFor(o.fulfilledBy),
          cancelledBy: staffFor(o.cancelledBy),
        }))}
      />
    </>
  );
}
