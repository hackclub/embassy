import { describe, expect, it } from "bun:test";
import {
  canTransitionFulfillment,
  parseBulkOrderIds,
  summarizeQueue,
} from "./fulfillment.service";

const ID_A = "ckq1a2b3c4d5e6f7g8h9i0j";
const ID_B = "ckq9z8y7x6w5v4u3t2s1r0";
const ID_C = "ckq0o0p0q0r0s0t0u0v0w0";

describe("canTransitionFulfillment", () => {
  it("allows a pending order to be fulfilled and back again", () => {
    expect(canTransitionFulfillment("PENDING", "FULFILLED")).toBe(true);
    expect(canTransitionFulfillment("FULFILLED", "PENDING")).toBe(true);
  });

  it("refuses to un-cancel: refunds go through refundOrder, not a flip", () => {
    expect(canTransitionFulfillment("CANCELLED", "PENDING")).toBe(false);
    expect(canTransitionFulfillment("CANCELLED", "FULFILLED")).toBe(false);
  });

  it("refuses no-op transitions", () => {
    expect(canTransitionFulfillment("PENDING", "PENDING")).toBe(false);
    expect(canTransitionFulfillment("FULFILLED", "FULFILLED")).toBe(false);
  });
});

describe("parseBulkOrderIds", () => {
  it("reads repeated orderId entries from a bulk form", () => {
    expect(parseBulkOrderIds([ID_A, ID_B])).toEqual([ID_A, ID_B]);
  });

  it("collapses duplicates so a double-submit can't double-count", () => {
    expect(parseBulkOrderIds([ID_A, ID_A, ID_B])).toEqual([ID_A, ID_B]);
  });

  it("drops values that aren't order ids", () => {
    expect(
      parseBulkOrderIds([ID_A, "../../etc/passwd", "", "short", null, undefined, 42]),
    ).toEqual([ID_A]);
  });

  it("trims surrounding whitespace from pasted ids", () => {
    expect(parseBulkOrderIds([` ${ID_C} `])).toEqual([ID_C]);
  });

  it("caps the batch so one selection can't write unbounded rows", () => {
    const many = Array.from({ length: 250 }, () => ID_A);
    // deduped to one, but a batch of distinct ids is what matters here
    const distinct = Array.from(
      { length: 250 },
      (_, i) => `ckq${String(i).padStart(22, "0")}`,
    );
    expect(parseBulkOrderIds(many)).toEqual([ID_A]);
    expect(parseBulkOrderIds(distinct)).toHaveLength(100);
  });

  it("returns nothing for a single non-array entry that is invalid", () => {
    expect(parseBulkOrderIds("nope")).toEqual([]);
    expect(parseBulkOrderIds([])).toEqual([]);
  });
});

describe("summarizeQueue", () => {
  const day = 86_400_000;
  const now = Date.now();

  it("counts each status and only totals credits still owed", () => {
    const summary = summarizeQueue([
      { status: "PENDING", creditsSpent: 100, quantity: 2, createdAt: new Date(now) },
      { status: "PENDING", creditsSpent: 50, quantity: 1, createdAt: new Date(now - day) },
      { status: "FULFILLED", creditsSpent: 999, quantity: 3, createdAt: new Date(now) },
      { status: "CANCELLED", creditsSpent: 999, quantity: 3, createdAt: new Date(now) },
    ]);

    expect(summary.total).toBe(4);
    expect(summary.pending).toBe(2);
    expect(summary.fulfilled).toBe(1);
    expect(summary.cancelled).toBe(1);
    // a fulfilled or refunded order no longer owes anything
    expect(summary.pendingCredits).toBe(150);
    expect(summary.unitsToShip).toBe(3);
  });

  it("reports the oldest pending order, not the oldest order", () => {
    const summary = summarizeQueue([
      { status: "FULFILLED", creditsSpent: 1, quantity: 1, createdAt: new Date(now - 10 * day) },
      { status: "PENDING", creditsSpent: 1, quantity: 1, createdAt: new Date(now - 2 * day) },
      { status: "PENDING", creditsSpent: 1, quantity: 1, createdAt: new Date(now - 5 * day) },
    ]);

    expect(summary.oldestPendingAt?.getTime()).toBe(now - 5 * day);
  });

  it("handles an empty queue without throwing", () => {
    expect(summarizeQueue([])).toEqual({
      total: 0,
      pending: 0,
      fulfilled: 0,
      cancelled: 0,
      pendingCredits: 0,
      unitsToShip: 0,
      oldestPendingAt: null,
    });
  });
});
