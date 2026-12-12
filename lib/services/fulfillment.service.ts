import { prisma } from "@/lib/prisma";
import { refundOrder } from "./shop.service";
import type { ShopOrderStatus } from "../../generated/prisma/enums";

export type FulfillmentStatus = ShopOrderStatus;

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

const ORDER_ID_RE = /^[A-Za-z0-9_-]{20,64}$/;
const MAX_BULK = 100;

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
  actorId: string | null;
  note?: string | null;
}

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

export async function reopenOrders(orderIds: string[]): Promise<ReopenResult> {
  if (orderIds.length === 0) return { reopened: [], skipped: [] };

  return prisma.$transaction(async (tx) => {
    const result: ReopenResult = { reopened: [], skipped: [] };

    for (const id of orderIds) {
      const reopened = await tx.shopOrder.updateMany({
        where: {
          id,
          status: "FULFILLED",
          // grants were already exported and paid, reopening would pay them twice
          AND: [
            { OR: [{ fulfillmentMethod: null }, { fulfillmentMethod: { not: "GRANT" } }] },
            { item: { grantAmountCents: null } },
          ],
        },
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

    if (result.reopened.length > 0) {
      await tx.shopOrder.updateMany({
        where: { id: { in: result.reopened }, fulfillmentMethod: "SHIPPED" },
        data: { fulfillmentMethod: null, actualCostCents: null },
      });
    }

    return result;
  });
}

export async function reopenOrder(orderId: string): Promise<void> {
  const { skipped } = await reopenOrders([orderId]);
  if (skipped.length > 0) {
    const order = await prisma.shopOrder.findUnique({
      where: { id: orderId },
      select: {
        status: true,
        fulfillmentMethod: true,
        item: { select: { grantAmountCents: true } },
      },
    });
    const isGrant =
      order?.status === "FULFILLED" &&
      (order.fulfillmentMethod === "GRANT" || order.item.grantAmountCents !== null);
    throw new FulfillmentError(
      "not_reopenable",
      isGrant
        ? "Grant orders were already paid out and can't be put back in the queue."
        : "Only delivered orders can be put back in the queue.",
    );
  }
}

export interface RefundResult {
  refunded: string[];
  creditsRefunded: Record<string, number>;
  failed: { id: string; reason: string }[];
}

export async function refundOrders(
  orderIds: string[],
  options: { actorId: string | null; auditActor?: string },
): Promise<RefundResult> {
  const result: RefundResult = { refunded: [], creditsRefunded: {}, failed: [] };
  const now = new Date();

  for (const id of orderIds) {
    try {
      const refund = await refundOrder(id, {
        id: options.auditActor ?? options.actorId ?? "system",
        actorType: "ADMIN",
      });
      result.creditsRefunded[id] = refund.creditsRefunded;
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
