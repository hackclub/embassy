import { prisma } from "@/lib/prisma";
import { refundOrder } from "./shop.service";
import type { ShopOrderStatus } from "../../generated/prisma/enums";

/**
 * Prize fulfilment queue.
 *
 * Shop orders carry a single PENDING / FULFILLED / CANCELLED flag, so the
 * workflow here is deliberately thin: claim orders out of the queue, put
 * mistakes back, or refund them. Everything is a compare-and-set so two admins
 * working the same queue can't both claim an order, and every mutation is
 * audited.
 */

export type FulfillmentStatus = ShopOrderStatus;

/** Reopening is a correction, not a refund — credits were never returned. */
const ALLOWED_TRANSITIONS: Record<
  FulfillmentStatus,
  readonly FulfillmentStatus[]
> = {
  PENDING: ["FULFILLED"],
  FULFILLED: ["PENDING"],
  CANCELLED: [],
};

export function canTransitionFulfillment(
  from: FulfillmentStatus,
  to: FulfillmentStatus,
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export class FulfillmentError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "FulfillmentError";
    this.code = code;
  }
}

/** cuid() today, but shaped loosely so a future uuid() doesn't silently fail. */
const ORDER_ID_RE = /^[A-Za-z0-9_-]{20,64}$/;
const MAX_BULK = 100;

/**
 * Pull order ids out of a bulk form. Repeated `orderId` entries are collapsed,
 * malformed values dropped, and the list capped so a fat-fingered select can't
 * turn one click into an unbounded write.
 */
export function parseBulkOrderIds(entries: unknown): string[] {
  const raw = Array.isArray(entries) ? entries : [entries];
  const ids: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const id = entry.trim();
    if (!ORDER_ID_RE.test(id) || ids.includes(id)) continue;
    ids.push(id);
    if (ids.length >= MAX_BULK) break;
  }
  return ids;
}

export interface QueueSummary {
  total: number;
  pending: number;
  fulfilled: number;
  cancelled: number;
  pendingCredits: number;
  unitsToShip: number;
  /** Oldest order still waiting, so the queue shows what has been sat on. */
  oldestPendingAt: Date | null;
}

type SummarisableOrder = {
  status: FulfillmentStatus;
  creditsSpent: number;
  quantity: number;
  createdAt: Date;
};

export function summarizeQueue(
  orders: readonly SummarisableOrder[],
): QueueSummary {
  const summary: QueueSummary = {
    total: orders.length,
    pending: 0,
    fulfilled: 0,
    cancelled: 0,
    pendingCredits: 0,
    unitsToShip: 0,
    oldestPendingAt: null,
  };

  for (const order of orders) {
    if (order.status === "FULFILLED") {
      summary.fulfilled += 1;
      continue;
    }
    if (order.status === "CANCELLED") {
      summary.cancelled += 1;
      continue;
    }
    summary.pending += 1;
    summary.pendingCredits += order.creditsSpent;
    summary.unitsToShip += order.quantity;
    if (!summary.oldestPendingAt || order.createdAt < summary.oldestPendingAt) {
      summary.oldestPendingAt = order.createdAt;
    }
  }

  return summary;
}

export interface BulkResult {
  fulfilled: string[];
  skipped: string[];
}

export interface FulfillOptions {
  /** Admin user id recorded on the order. */
  actorId: string;
  /**
   * Delivery pointer — a grant link, tracking URL, or where the prize was
   * handed over. This is what makes a posted order resolvable later.
   */
  note?: string | null;
}

/**
 * Claim orders out of the queue. Each order is claimed with its own
 * conditional update inside one transaction, so the returned `fulfilled` list
 * is exactly what this call won — a concurrent admin's orders land in
 * `skipped` rather than being double-reported.
 */
export async function fulfillOrders(
  orderIds: string[],
  options: FulfillOptions,
): Promise<BulkResult> {
  if (orderIds.length === 0) return { fulfilled: [], skipped: [] };

  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const result: BulkResult = { fulfilled: [], skipped: [] };

    for (const id of orderIds) {
      const claimed = await tx.shopOrder.updateMany({
        where: { id, status: "PENDING" },
        data: {
          status: "FULFILLED",
          fulfilledAt: now,
          fulfilledById: options.actorId,
          // A later batch without a note must not erase an earlier one.
          ...(options.note ? { fulfillmentNote: options.note } : {}),
        },
      });
      if (claimed.count === 1) result.fulfilled.push(id);
      else result.skipped.push(id);
    }

    return result;
  });
}

export interface ReopenResult {
  reopened: string[];
  skipped: string[];
}

/**
 * Put fulfilled orders back in the queue. Clears the fulfilment metadata so a
 * reopened order doesn't keep claiming to have been posted.
 */
export async function reopenOrders(orderIds: string[]): Promise<ReopenResult> {
  if (orderIds.length === 0) return { reopened: [], skipped: [] };

  return prisma.$transaction(async (tx) => {
    const result: ReopenResult = { reopened: [], skipped: [] };

    for (const id of orderIds) {
      const reopened = await tx.shopOrder.updateMany({
        where: { id, status: "FULFILLED" },
        data: {
          status: "PENDING",
          fulfilledAt: null,
          fulfilledById: null,
          fulfillmentNote: null,
        },
      });
      if (reopened.count === 1) result.reopened.push(id);
      else result.skipped.push(id);
    }

    return result;
  });
}

/** Single-order convenience wrapper; throws when the order isn't fulfilled. */
export async function reopenOrder(orderId: string): Promise<void> {
  const { skipped } = await reopenOrders([orderId]);
  if (skipped.length > 0) {
    throw new FulfillmentError(
      "not_reopenable",
      "Only delivered orders can be put back in the queue.",
    );
  }
}

export interface RefundResult {
  refunded: string[];
  failed: { id: string; reason: string }[];
}

/**
 * Cancel and refund. `refundOrder` owns the credits/restock/passport side
 * effects and is already idempotent, but it commits per order — so a batch
 * refund is deliberately not one transaction: a single bad order must not roll
 * back refunds admins already gave out.
 */
export async function refundOrders(
  orderIds: string[],
  options: { actorId: string },
): Promise<RefundResult> {
  const result: RefundResult = { refunded: [], failed: [] };
  const now = new Date();

  for (const id of orderIds) {
    try {
      await refundOrder(id);
      // `refundOrder` owns the credit/stock side effects; this only stamps who
      // cancelled it, which refundOrder has no business knowing about.
      await prisma.shopOrder.updateMany({
        where: { id, status: "CANCELLED", cancelledAt: null },
        data: { cancelledAt: now, cancelledById: options.actorId },
      });
      result.refunded.push(id);
    } catch (err) {
      result.failed.push({
        id,
        reason: err instanceof Error ? err.message : "Unknown error",
      });
    }
  }

  return result;
}

export async function pendingOrderCount(): Promise<number> {
  return prisma.shopOrder.count({ where: { status: "PENDING" } });
}
