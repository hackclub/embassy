import { beforeEach, describe, expect, mock, test } from "bun:test";

let claimCount = 1;
type ClaimArgs = { where: unknown; data: Record<string, unknown> };
const updateMany = mock<(args: ClaimArgs) => Promise<{ count: number }>>(async () => ({
  count: claimCount,
}));
let foundStatus: string | null = "FULFILLED";
const findUnique = mock(async () => (foundStatus ? { status: foundStatus } : null));
mock.module("@/lib/prisma", () => ({
  prisma: { shopOrder: { updateMany, findUnique } },
}));

const service = await import("./fulfillment-finish.service");

beforeEach(() => {
  claimCount = 1;
  foundStatus = "FULFILLED";
  updateMany.mockClear();
});

describe("markOrderShipped", () => {
  test("claims only pending orders and records the actual cost", async () => {
    await service.markOrderShipped("order-1", {
      actorId: "admin-1",
      actualCostCents: 725,
      note: "track",
    });
    const args = updateMany.mock.calls[0]?.[0];
    if (!args) throw new Error("no update call");
    expect(args.where).toEqual({ id: "order-1", status: "PENDING" });
    expect(args.data).toMatchObject({
      status: "FULFILLED",
      fulfillmentMethod: "SHIPPED",
      actualCostCents: 725,
      fulfilledById: "admin-1",
      fulfillmentNote: "track",
    });
  });

  test("refuses an order that is no longer pending", async () => {
    claimCount = 0;
    await expect(
      service.markOrderShipped("order-1", {
        actorId: "admin-1",
        actualCostCents: 1,
        note: null,
      }),
    ).rejects.toMatchObject({ code: "not_pending" });
  });
});

describe("sendOrderAsGrant", () => {
  test("keeps the order pending and stores the grant total and reason", async () => {
    await service.sendOrderAsGrant("order-1", {
      grantCents: 1250,
      reason: "out of stock",
    });
    const args = updateMany.mock.calls[0]?.[0];
    if (!args) throw new Error("no update call");
    expect(args.where).toEqual({
      id: "order-1",
      status: "PENDING",
      creditsSpent: { gte: 28 },
    });
    expect(args.data).toEqual({
      fulfillmentMethod: "GRANT",
      fallbackGrantCents: 1250,
      fallbackGrantReason: "out of stock",
    });
  });

  test("refuses an order that is no longer pending", async () => {
    claimCount = 0;
    await expect(
      service.sendOrderAsGrant("order-1", {
        grantCents: 100,
        reason: "none left",
      }),
    ).rejects.toMatchObject({ code: "not_pending" });
  });
});

describe("sendOrderAsGrant cap", () => {
  test("reports the cap when a pending order spent too few stamps", async () => {
    claimCount = 0;
    foundStatus = "PENDING";
    await expect(
      service.sendOrderAsGrant("order-1", { grantCents: 9000, reason: "none left" }),
    ).rejects.toMatchObject({ code: "over_grant_cap" });
  });
});

describe("moveGrantToManual", () => {
  test("clears the grant on a pending converted order only", async () => {
    await service.moveGrantToManual("order-1");
    const args = updateMany.mock.calls[0]?.[0];
    if (!args) throw new Error("no update call");
    expect(args.where).toEqual({ id: "order-1", status: "PENDING", fulfillmentMethod: "GRANT" });
    expect(args.data).toEqual({
      fulfillmentMethod: null,
      fallbackGrantCents: null,
      fallbackGrantReason: null,
    });
  });

  test("refuses when the order is no longer a pending grant", async () => {
    claimCount = 0;
    await expect(service.moveGrantToManual("order-1")).rejects.toMatchObject({
      code: "not_pending",
    });
  });
});
