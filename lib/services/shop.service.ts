import { prisma } from "@/lib/prisma";
import { spendCredits } from "./credits.service";

/** Kept in sync with PASSPORT_CATEGORY in app/actions/me.ts. */
const PASSPORT_CATEGORY = "passport";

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
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

// per-user advisory lock; call before any read-then-write check
export async function lockUserPurchases(tx: Tx, userId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`embassy:buy:${userId}`}))`;
}

export async function buyItemInTx(
  tx: Tx,
  userId: string,
  itemId: string,
  quantity = 1,
  description?: string,
): Promise<BuyItemResult> {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new ShopError(
      "invalid_quantity",
      "Quantity must be a positive whole number.",
    );
  }

  await lockUserPurchases(tx, userId);

  const item = await tx.shopItem.findUnique({ where: { id: itemId } });
  if (!item || !item.isActive) {
    throw new ShopError("unavailable", "That item isn't available right now.");
  }

  const total = item.price * quantity;

  if (item.stock !== null && item.stock >= 0) {
    if (item.stock < quantity) {
      throw new ShopError(
        "out_of_stock",
        `Only ${item.stock} of "${item.name}" left in stock.`,
      );
    }
  }

  const balance = (await tx.user.findUnique({
    where: { id: userId },
    select: { creditsBalance: true },
  }))?.creditsBalance ?? 0;
  if (balance < total) {
    const shortfall = total - balance;
    throw new ShopError(
      "insufficient_credits",
      `You need ${shortfall} more credit${shortfall === 1 ? "" : "s"} to buy ${quantity} × ${item.name}.`,
    );
  }

  if (item.maxPerUser >= 0) {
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

  const order = await tx.shopOrder.create({
    data: {
      userId,
      itemId: item.id,
      quantity,
      creditsSpent: total,
      status: "PENDING",
      note: description ?? null,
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
      },
      tx,
    );
  }

  if (item.stock !== null && item.stock >= 0) {
    // conditional decrement, stock can't go negative
    const decremented = await tx.shopItem.updateMany({
      where: { id: item.id, stock: { gte: quantity } },
      data: { stock: { decrement: quantity } },
    });
    if (decremented.count === 0) {
      throw new ShopError("out_of_stock", `"${item.name}" just sold out.`);
    }
  }

  return { orderId: order.id, newBalance };
}

// prefer buyItemInTx inside a transaction; this opens its own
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

export async function refundOrder(orderId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const order = await tx.shopOrder.findUnique({
      where: { id: orderId },
      include: { item: true },
    });
    if (!order) throw new ShopError("not_found", "Order not found.");

    // Claim the cancellation so concurrent refunds can't both pay.
    //
    // The predicate must be `PENDING`, not `not: "CANCELLED"`. A FULFILLED
    // order means the prize was already handed over (or the grant link sent),
    // so refunding it would pay the buyer back *and* return the stock to
    // sellable -- they keep the prize and the credits. The passport branch
    // below already refused DELIVERED for exactly this reason; the shop order
    // needs the same floor. Returning an already-shipped prize is a separate
    // operation with its own transition, not a refund.
    const claimed = await tx.shopOrder.updateMany({
      where: { id: orderId, status: "PENDING" },
      data: { status: "CANCELLED" },
    });
    if (claimed.count === 0) {
      // Distinguish "someone already cancelled it" from "it was already
      // fulfilled", because the two need different operator action.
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
      await tx.creditTransaction.create({
        data: {
          userId: order.userId,
          amount: order.creditsSpent,
          type: "REFUNDED",
          shopOrderId: order.id,
          description: `Refund for cancelled order: ${order.item.name}`,
        },
      });

      await tx.user.update({
        where: { id: order.userId },
        data: { creditsBalance: { increment: order.creditsSpent } },
      });
    }

    if (order.item.stock !== null && order.item.stock >= 0) {
      await tx.shopItem.update({
        where: { id: order.item.id },
        data: { stock: { increment: order.quantity } },
      });
    }

    // A refunded passport must stop being fulfilled, or the buyer keeps both the
    // passport and the refunded credits and the active order blocks another buy.
    if (order.item.category === PASSPORT_CATEGORY) {
      await tx.passportOrder.updateMany({
        where: {
          shopOrderId: order.id,
          currentState: { notIn: ["DELIVERED", "CANCELLED", "ERROR"] },
        },
        data: {
          // OrderTransition carries the lifecycle; OrderStatus is only the
          // PENDING/CONFIRMED/SHIPPED fulfilment flag, owned by order transitions.
          currentState: "CANCELLED",
          note: "Cancelled and refunded from the Embassy shop.",
        },
      });
    }
  });
}
