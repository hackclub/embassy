import { auditLog } from "@/lib/audit";
import { createLogger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { resolveInternalCost } from "@/lib/shop-cost";
import { overInternalCost } from "@/lib/shop-fulfillment-input";
import {
  fulfillOrders,
  refundOrders,
  reopenOrder,
  reopenOrders,
} from "./fulfillment.service";
import {
  markOrderShipped,
  moveGrantToManual,
  sendOrderAsGrant,
} from "./fulfillment-finish.service";
import { buildGrantCsv } from "./grant-export.service";
import { notifyOrdersFulfilled } from "./order-notify.service";
import { loadMakerRegion } from "./shop-pricing.service";

export interface FulfillmentActor {
  userId: string | null;
  auditActor: string;
}

const log = createLogger({ component: "fulfillment-admin" });

async function auditOrder(
  actor: FulfillmentActor,
  orderId: string,
  entry: {
    action: string;
    description: string;
    beforeValue?: unknown;
    afterValue?: unknown;
  },
) {
  await auditLog({
    entityType: "ShopOrder",
    entityId: orderId,
    actor: actor.auditActor,
    actorType: "ADMIN",
    ...entry,
  });
}

async function notifyQuietly(orderIds: readonly string[], what: string) {
  try {
    return (await notifyOrdersFulfilled(orderIds)).queued;
  } catch (error) {
    log.error(
      { err: error instanceof Error ? error.message : String(error) },
      what,
    );
    return 0;
  }
}

export async function fulfillWithAudit(
  actor: FulfillmentActor,
  orderIds: string[],
  note: string | null,
) {
  const result = await fulfillOrders(orderIds, { actorId: actor.userId, note });
  for (const id of result.fulfilled) {
    await auditOrder(actor, id, {
      action: "SHOP_ORDER_FULFILLED",
      beforeValue: { status: "PENDING" },
      afterValue: { status: "FULFILLED", note },
      description: note
        ? `Marked shop order as delivered: ${note}`
        : "Marked shop order as delivered",
    });
  }
  await notifyQuietly(
    result.fulfilled,
    "fulfilled-order DMs could not be queued",
  );
  return result;
}

const reopenAudit = {
  action: "SHOP_ORDER_REOPENED",
  beforeValue: { status: "FULFILLED" },
  afterValue: { status: "PENDING" },
  description: "Put a delivered shop order back in the queue",
};

export async function reopenManyWithAudit(
  actor: FulfillmentActor,
  orderIds: string[],
) {
  const result = await reopenOrders(orderIds);
  for (const id of result.reopened) await auditOrder(actor, id, reopenAudit);
  return result;
}

export async function reopenOneWithAudit(
  actor: FulfillmentActor,
  orderId: string,
) {
  await reopenOrder(orderId);
  await auditOrder(actor, orderId, reopenAudit);
}

export async function refundWithAudit(
  actor: FulfillmentActor,
  orderIds: string[],
) {
  const result = await refundOrders(orderIds, {
    actorId: actor.userId,
    auditActor: actor.auditActor,
  });
  for (const id of result.refunded) {
    const credits = result.creditsRefunded[id] ?? 0;
    await auditOrder(actor, id, {
      action: "SHOP_ORDER_CANCELLED",
      afterValue: { status: "CANCELLED", creditsRefunded: credits },
      description: `Cancelled shop order and refunded ${credits} credits`,
    });
  }
  return result;
}

export async function shipWithAudit(
  actor: FulfillmentActor,
  orderId: string,
  input: { actualCostCents: number; note: string | null },
) {
  const order = await prisma.shopOrder.findUnique({
    where: { id: orderId },
    select: {
      userId: true,
      quantity: true,
      unitCostCents: true,
      item: {
        select: {
          costCents: true,
          regionPrices: { select: { region: true, costCents: true } },
        },
      },
    },
  });
  if (!order) return { found: false as const };
  // orders from before the snapshot fall back to the buyer's current region
  const unitCostCents =
    order.unitCostCents ??
    resolveInternalCost(
      order.item,
      order.item.regionPrices,
      await loadMakerRegion(prisma, order.userId),
    );

  await markOrderShipped(orderId, { actorId: actor.userId, ...input });
  await auditOrder(actor, orderId, {
    action: "SHOP_ORDER_SHIPPED",
    beforeValue: { status: "PENDING" },
    afterValue: {
      status: "FULFILLED",
      fulfillmentMethod: "SHIPPED",
      actualCostCents: input.actualCostCents,
      note: input.note,
    },
    description: "Marked shop order as shipped with its actual cost",
  });
  await notifyQuietly([orderId], "shipped-order DM could not be queued");
  return {
    found: true as const,
    overCost: overInternalCost(
      input.actualCostCents,
      unitCostCents,
      order.quantity,
    ),
  };
}

export async function queueGrantWithAudit(
  actor: FulfillmentActor,
  orderId: string,
  grant: { grantCents: number; reason: string },
) {
  await sendOrderAsGrant(orderId, grant);
  await auditOrder(actor, orderId, {
    action: "SHOP_ORDER_GRANT_QUEUED",
    beforeValue: { status: "PENDING" },
    afterValue: {
      status: "PENDING",
      fulfillmentMethod: "GRANT",
      fallbackGrantCents: grant.grantCents,
      reason: grant.reason,
    },
    description: "Queued shop order to be sent as an HCB grant",
  });
}

export async function unqueueGrantWithAudit(
  actor: FulfillmentActor,
  orderId: string,
) {
  await moveGrantToManual(orderId);
  await auditOrder(actor, orderId, {
    action: "SHOP_ORDER_GRANT_UNQUEUED",
    beforeValue: { status: "PENDING", fulfillmentMethod: "GRANT" },
    afterValue: { status: "PENDING", fulfillmentMethod: null },
    description:
      "Moved a shop order from the grant queue back to manual fulfillment",
  });
}

function dateStamp(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export async function exportGrantsWithAudit(
  actor: FulfillmentActor,
  markFulfilled: boolean,
  onlyIds?: readonly string[],
) {
  let { csv, orderIds } = await buildGrantCsv(onlyIds);
  let dmQueued = 0;
  if (markFulfilled && orderIds.length > 0) {
    const { fulfilled } = await fulfillOrders(orderIds, {
      actorId: actor.userId,
    });
    // another export or a refund can take an order first, and it must not be paid from this file
    if (fulfilled.length < orderIds.length) {
      ({ csv, orderIds } = await buildGrantCsv(fulfilled, "FULFILLED"));
    }
    dmQueued = await notifyQuietly(
      fulfilled,
      "fulfilled-order DMs could not be queued",
    );
  }
  const stamp = dateStamp(new Date());
  await auditLog({
    entityType: "GrantExport",
    entityId: `grant-export-${stamp}`,
    action: "GRANT_EXPORTED",
    actor: actor.auditActor,
    actorType: "ADMIN",
    afterValue: { count: orderIds.length, markFulfilled, dmQueued, stamp },
    description: `Exported ${orderIds.length} card grants${markFulfilled ? " and marked them fulfilled" : ""}.`,
  });
  return { csv, orderIds, stamp };
}
