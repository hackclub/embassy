import { prisma } from "@/lib/prisma";
import { auditLog } from "@/lib/audit";
import { purchaseRefusal, resolveItemPrice } from "@/lib/shop-pricing";
import { resolveInternalCost } from "@/lib/shop-cost";
import { loadMakerRegion } from "./shop-pricing.service";
import { isItemLocked } from "./goalLock";
import { spendCredits } from "./credits.service";
import type { CreditActor } from "./credits.service";

export class ShopError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface BuyItemResult {
  orderId: string;
  newBalance: number;
  creditsSpent: number;
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export async function lockUserPurchases(tx: Tx, userId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`embassy:buy:${userId}`}))`;
}

type StockedItem = { id: string; name: string; stock: number | null };

export function assertInStock(item: StockedItem, quantity: number): void {
  if (item.stock !== null && item.stock >= 0 && item.stock < quantity) {
    throw new ShopError("out_of_stock", `Only ${item.stock} of "${item.name}" left in stock.`);
  }
}

export function assertPriceNotRaised(name: string, price: number, expectedPrice?: number): void {
  if (expectedPrice !== undefined && price > expectedPrice) {
    throw new ShopError(
      "price_changed",
      `The price of "${name}" went up to ${price} stamps. Check it, then buy again.`,
    );
  }
}

export async function reserveStock(tx: Tx, item: StockedItem, quantity: number): Promise<void> {
  if (item.stock === null || item.stock < 0) return;
  const decremented = await tx.shopItem.updateMany({
    where: { id: item.id, stock: { gte: quantity } },
    data: { stock: { decrement: quantity } },
  });
  if (decremented.count === 0) {
    throw new ShopError("out_of_stock", `"${item.name}" just sold out.`);
  }
}

export async function assertNotLocked(tx: Tx, itemId: string): Promise<void> {
  if (await isItemLocked(tx, itemId)) {
    throw new ShopError("locked", "This item is locked until we reach the community goal.");
  }
}

export async function assertWithinLimit(
  tx: Tx,
  userId: string,
  item: { id: string; name: string; maxPerUser: number },
  quantity: number,
): Promise<void> {
  if (item.maxPerUser < 0) return;
  const ownedAgg = await tx.shopOrder.aggregate({
    where: { userId, itemId: item.id, status: { not: "CANCELLED" } },
    _sum: { quantity: true },
  });
  const owned = ownedAgg._sum.quantity ?? 0;
  if (owned + quantity > item.maxPerUser) {
    const remaining = item.maxPerUser - owned;
    throw new ShopError(
      "limit_reached",
      remaining <= 0
        ? `You've reached the limit of ${item.maxPerUser} × "${item.name}".`
        : `You can only buy ${remaining} more of "${item.name}".`,
    );
  }
}

export async function buyItemInTx(
  tx: Tx,
  userId: string,
  itemId: string,
  quantity = 1,
  description?: string,
  visitorId?: string | null,
  expectedPrice?: number,
  onceKey?: string | null,
): Promise<BuyItemResult> {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new ShopError(
      "invalid_quantity",
      "Quantity must be a positive whole number.",
    );
  }

  await lockUserPurchases(tx, userId);

  const item = await tx.shopItem.findUnique({
    where: { id: itemId },
    include: { regionPrices: true },
  });
  if (!item || !item.isActive) {
    throw new ShopError("unavailable", "That item isn't available right now.");
  }
  await assertNotLocked(tx, item.id);

  const makerRegion = await loadMakerRegion(tx, userId);
  const resolution = resolveItemPrice(item.price, item.regionPrices, makerRegion);
  const refusal = purchaseRefusal(resolution);
  if (refusal) throw new ShopError(refusal.code, refusal.message);
  if (resolution.status !== "priced") {
    throw new ShopError("unavailable", "That item isn't available right now.");
  }

  assertPriceNotRaised(item.name, resolution.price, expectedPrice);
  const total = resolution.price * quantity;

  assertInStock(item, quantity);

  const balance = (await tx.user.findUnique({
    where: { id: userId },
    select: { creditsBalance: true },
  }))?.creditsBalance ?? 0;
  if (balance < total) {
    const shortfall = total - balance;
    throw new ShopError(
      "insufficient_credits",
      `You need ${shortfall} more stamp${shortfall === 1 ? "" : "s"} to buy ${quantity} × ${item.name}.`,
    );
  }

  await assertWithinLimit(tx, userId, item, quantity);

  const order = await tx.shopOrder.create({
    data: {
      userId,
      itemId: item.id,
      quantity,
      creditsSpent: total,
      status: "PENDING",
      note: description ?? null,
      visitorId: visitorId ?? null,
      onceKey: onceKey ?? null,
      region: makerRegion,
      unitCostCents: resolveInternalCost(item, item.regionPrices, makerRegion),
    },
  });

  let newBalance = balance;
  if (total > 0) {
    newBalance = await spendCredits(
      {
        userId,
        amount: total,
        shopOrderId: order.id,
        description: description ?? `Bought ${quantity} × ${item.name}`,
        actor: { id: userId, actorType: "RECIPIENT" },
        itemId: item.id,
        itemName: item.name,
        quantity,
      },
      tx,
    );
  }

  await reserveStock(tx, item, quantity);

  return { orderId: order.id, newBalance, creditsSpent: total };
}

export async function buyItem(
  userId: string,
  itemId: string,
  quantity = 1,
  description?: string,
): Promise<BuyItemResult> {
  return prisma.$transaction((tx) =>
    buyItemInTx(tx, userId, itemId, quantity, description),
  );
}

export interface RefundOrderResult {
  creditsRefunded: number;
}

export async function refundOrder(
  orderId: string,
  actor: CreditActor,
): Promise<RefundOrderResult> {
  return prisma.$transaction(async (tx) => {
    const order = await tx.shopOrder.findUnique({
      where: { id: orderId },
      include: { item: true },
    });
    if (!order) throw new ShopError("not_found", "Order not found.");

    const claimed = await tx.shopOrder.updateMany({
      where: { id: orderId, status: "PENDING" },
      data: { status: "CANCELLED" },
    });
    if (claimed.count === 0) {
      const current = await tx.shopOrder.findUnique({
        where: { id: orderId },
        select: { status: true },
      });
      if (current?.status === "CANCELLED") {
        throw new ShopError("already_cancelled", "Order is already cancelled.");
      }
      throw new ShopError(
        "not_refundable",
        "This order was already fulfilled, so it can no longer be refunded. " +
          "Return the prize through the order flow instead.",
      );
    }

    if (order.creditsSpent > 0) {
      // a gift order belongs to the receiver but the sender paid for it
      const gift = await tx.shopGift.findUnique({
        where: { shopOrderId: order.id },
        select: { senderId: true },
      });
      const payerId = gift?.senderId ?? order.userId;

      await tx.creditTransaction.create({
        data: {
          userId: payerId,
          amount: order.creditsSpent,
          type: "REFUNDED",
          shopOrderId: order.id,
          description: `Refund for cancelled order: ${order.item.name}`,
        },
      });

      const refunded = await tx.user.update({
        where: { id: payerId },
        data: { creditsBalance: { increment: order.creditsSpent } },
        select: { creditsBalance: true },
      });

      await auditLog(
        {
          entityType: "ShopOrder",
          entityId: order.id,
          action: "CREDITS_REFUNDED",
          actor: actor.id,
          actorType: actor.actorType,
          beforeValue: { status: "PENDING", creditsSpent: order.creditsSpent },
          afterValue: {
            status: "CANCELLED",
            amount: order.creditsSpent,
            balanceBefore: refunded.creditsBalance - order.creditsSpent,
            balanceAfter: refunded.creditsBalance,
            userId: payerId,
            itemId: order.itemId,
            quantity: order.quantity,
          },
          description:
            `Refunded ${order.creditsSpent} credits for cancelled order ` +
            `"${order.item.name}"`,
        },
        tx,
      );
    }

    if (order.item.stock !== null && order.item.stock >= 0) {
      // guarded again: the item may have been made unlimited since the read
      await tx.shopItem.updateMany({
        where: { id: order.item.id, stock: { gte: 0 } },
        data: { stock: { increment: order.quantity } },
      });
    }

    // matched by the order alone: the item's category may have been edited since the sale
    await tx.passportOrder.updateMany({
      where: {
        shopOrderId: order.id,
        currentState: { notIn: ["DELIVERED", "CANCELLED", "ERROR"] },
      },
      data: {
        currentState: "CANCELLED",
        note: "Cancelled and refunded from the Embassy shop.",
      },
    });

    return { creditsRefunded: order.creditsSpent };
  });
}
