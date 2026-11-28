import { prisma } from "@/lib/prisma";
import { FulfillmentError } from "./fulfillment.service";

export async function markOrderShipped(
  orderId: string,
  options: { actorId: string; actualCostCents: number; note: string | null },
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
  const claimed = await prisma.shopOrder.updateMany({
    where: { id: orderId, status: "PENDING" },
    data: {
      fulfillmentMethod: "GRANT",
      fallbackGrantCents: options.grantCents,
      fallbackGrantReason: options.reason,
    },
  });
  if (claimed.count === 0) {
    throw new FulfillmentError(
      "not_pending",
      "That order was already handled.",
    );
  }
}
