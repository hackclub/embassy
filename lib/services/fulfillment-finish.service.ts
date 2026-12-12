import { prisma } from "@/lib/prisma";
import { minCreditsForGrant } from "@/lib/shop-fulfillment-input";
import { FulfillmentError } from "./fulfillment.service";

export async function markOrderShipped(
  orderId: string,
  options: { actorId: string | null; actualCostCents: number; note: string | null },
): Promise<void> {
  const claimed = await prisma.shopOrder.updateMany({
    where: { id: orderId, status: "PENDING" },
    data: {
      status: "FULFILLED",
      fulfillmentMethod: "SHIPPED",
      actualCostCents: options.actualCostCents,
      fulfilledAt: new Date(),
      fulfilledById: options.actorId,
      ...(options.note ? { fulfillmentNote: options.note } : {}),
    },
  });
  if (claimed.count === 0) {
    throw new FulfillmentError(
      "not_pending",
      "That order was already handled.",
    );
  }
}

export async function sendOrderAsGrant(
  orderId: string,
  options: { grantCents: number; reason: string },
): Promise<void> {
  // the cap lives in the where clause so a stale form can't overpay
  const claimed = await prisma.shopOrder.updateMany({
    where: {
      id: orderId,
      status: "PENDING",
      creditsSpent: { gte: minCreditsForGrant(options.grantCents) },
    },
    data: {
      fulfillmentMethod: "GRANT",
      fallbackGrantCents: options.grantCents,
      fallbackGrantReason: options.reason,
    },
  });
  if (claimed.count > 0) return;

  const order = await prisma.shopOrder.findUnique({
    where: { id: orderId },
    select: { status: true },
  });
  if (order?.status === "PENDING") {
    throw new FulfillmentError(
      "over_grant_cap",
      "That grant is more than the stamps spent cover.",
    );
  }
  throw new FulfillmentError("not_pending", "That order was already handled.");
}

export async function moveGrantToManual(orderId: string): Promise<void> {
  const claimed = await prisma.shopOrder.updateMany({
    where: { id: orderId, status: "PENDING", fulfillmentMethod: "GRANT" },
    data: {
      fulfillmentMethod: null,
      fallbackGrantCents: null,
      fallbackGrantReason: null,
    },
  });
  if (claimed.count === 0) {
    throw new FulfillmentError(
      "not_pending",
      "That order isn't a pending grant any more.",
    );
  }
}
