import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { McpServer } from "@modelcontextprotocol/server";
import type { McpActor } from "./shared";

const auditLog = mock<(params: unknown) => Promise<undefined>>(async () => undefined);
mock.module("@/lib/audit", () => ({ auditLog }));

let storedItem: { name: string; isPinned: boolean } | null = null;
let updateManyCount = 1;
const findItem = mock(async () => storedItem);
const updateManyItems = mock(async () => ({ count: updateManyCount }));
const findOrder = mock(async () => ({
  userId: "maker-1",
  item: { name: "Sticker" },
  quantity: 2,
  cancelledAt: new Date("2026-11-26T00:00:00.000Z"),
  user: { creditsBalance: 40 },
}));
mock.module("@/lib/prisma", () => ({
  prisma: {
    shopItem: { findUnique: findItem, updateMany: updateManyItems },
    shopOrder: { findUnique: findOrder },
  },
}));

type RefundOutcome = {
  refunded: string[];
  creditsRefunded: Record<string, number>;
  failed: { id: string; reason: string }[];
};
let refundOutcome: RefundOutcome = { refunded: [], creditsRefunded: {}, failed: [] };
const refundOrders = mock<
  (orderIds: string[], options: { actorId: string }) => Promise<RefundOutcome>
>(async () => refundOutcome);
mock.module("@/lib/services/fulfillment.service", () => ({ refundOrders }));

let rateLimitAllowed = true;
const realRateLimit = await import("@/lib/rate-limit");
mock.module("@/lib/rate-limit", () => ({
  ...realRateLimit,
  rateLimitIdentifier: async () => ({
    allowed: rateLimitAllowed,
    remaining: 0,
    resetTime: Date.now() + 60_000,
    totalRequests: 1,
  }),
}));

const { registerWriteTools } = await import("./write-tools");

type ToolResult = { structuredContent: Record<string, unknown> };

function writeTool<Args>(toolName: string, role: McpActor["role"]) {
  let handler: ((args: Args) => Promise<ToolResult>) | undefined;
  const server = {
    registerTool(name: string, _definition: unknown, callback: typeof handler) {
      if (name === toolName) handler = callback;
    },
  } as unknown as McpServer;
  registerWriteTools(server, {
    userId: "admin-1",
    role,
    scopes: ["admin:read", "admin:write"],
    tokenId: "token-1",
    tokenName: "test",
    expiresAt: null,
  });
  if (!handler) throw new Error(`${toolName} was not registered`);
  return handler;
}

function pinTool(role: McpActor["role"]) {
  return writeTool<{ id: string; isPinned: boolean }>("set_shop_item_pinned", role);
}

function refundTool(role: McpActor["role"]) {
  return writeTool<{ orderId: string; reason?: string }>("refund_shop_order", role);
}

beforeEach(() => {
  auditLog.mockClear();
  findItem.mockClear();
  updateManyItems.mockClear();
  findOrder.mockClear();
  refundOrders.mockClear();
  refundOutcome = { refunded: ["order-1"], creditsRefunded: { "order-1": 30 }, failed: [] };
  storedItem = { name: "Sticker", isPinned: false };
  updateManyCount = 1;
  rateLimitAllowed = true;
});

describe("set_shop_item_pinned", () => {
  test("pins an unpinned item through the guarded update and audits it", async () => {
    const result = await pinTool("ADMIN")({ id: "item-1", isPinned: true });

    expect(result.structuredContent).toEqual({
      changed: true,
      id: "item-1",
      name: "Sticker",
      isPinned: true,
      before: { isPinned: false },
      after: { isPinned: true },
    });
    expect(updateManyItems).toHaveBeenCalledWith({
      where: { id: "item-1", isPinned: false },
      data: { isPinned: true },
    });
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "SHOP_ITEM_PIN_CHANGED",
        actor: "admin-1",
        beforeValue: { isPinned: false },
        afterValue: { isPinned: true },
      }),
    );
  });

  test("unpins a pinned item", async () => {
    storedItem = { name: "Sticker", isPinned: true };

    const result = await pinTool("ADMIN")({ id: "item-1", isPinned: false });

    expect(result.structuredContent).toMatchObject({ changed: true, isPinned: false });
    expect(updateManyItems).toHaveBeenCalledWith({
      where: { id: "item-1", isPinned: true },
      data: { isPinned: false },
    });
  });

  test("leaves an item that already has the requested state alone", async () => {
    storedItem = { name: "Sticker", isPinned: true };

    const result = await pinTool("ADMIN")({ id: "item-1", isPinned: true });

    expect(result.structuredContent).toEqual({
      changed: false,
      id: "item-1",
      name: "Sticker",
      isPinned: true,
      before: { isPinned: true },
      after: { isPinned: true },
    });
    expect(updateManyItems).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  test("refuses a write token whose owner is below admin", async () => {
    await expect(pinTool("ORGANIZER")({ id: "item-1", isPinned: true })).rejects.toThrow(
      "You need admin access.",
    );

    expect(updateManyItems).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  test("reports a conflict when the row changed between read and write", async () => {
    updateManyCount = 0;

    await expect(pinTool("ADMIN")({ id: "item-1", isPinned: true })).rejects.toThrow(
      /changed by someone else/,
    );

    expect(auditLog).not.toHaveBeenCalled();
  });

  test("rejects a missing item", async () => {
    storedItem = null;

    await expect(pinTool("ADMIN")({ id: "item-1", isPinned: true })).rejects.toThrow(
      "That item no longer exists.",
    );
  });

  test("stops at the write rate limit before reading the item", async () => {
    rateLimitAllowed = false;

    await expect(pinTool("ADMIN")({ id: "item-1", isPinned: true })).rejects.toThrow(
      /rate limit/,
    );

    expect(findItem).not.toHaveBeenCalled();
  });
});

describe("refund_shop_order", () => {
  test("refunds a pending order as a superadmin and audits it with the reason", async () => {
    const result = await refundTool("SUPERADMIN")({ orderId: "order-1", reason: "duplicate" });

    expect(refundOrders).toHaveBeenCalledWith(["order-1"], { actorId: "admin-1" });
    expect(result.structuredContent).toEqual({
      refunded: true,
      orderId: "order-1",
      userId: "maker-1",
      itemName: "Sticker",
      quantity: 2,
      creditsRefunded: 30,
      balance: 40,
      cancelledAt: "2026-11-26T00:00:00.000Z",
    });
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        entityId: "order-1",
        action: "SHOP_ORDER_CANCELLED",
        actor: "admin-1",
        afterValue: { status: "CANCELLED", creditsRefunded: 30, reason: "duplicate", via: "mcp" },
      }),
    );
  });

  test("refuses an admin who is not a superadmin, like the fulfillment page", async () => {
    await expect(refundTool("ADMIN")({ orderId: "order-1" })).rejects.toThrow(
      "Only superadmins can cancel and refund orders.",
    );

    expect(refundOrders).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  test("surfaces why the service refused and writes no audit entry", async () => {
    refundOutcome = {
      refunded: [],
      creditsRefunded: {},
      failed: [{ id: "order-1", reason: "Order is already cancelled." }],
    };

    await expect(refundTool("SUPERADMIN")({ orderId: "order-1" })).rejects.toThrow(
      "Order is already cancelled.",
    );

    expect(auditLog).not.toHaveBeenCalled();
  });

  test("stops at the write rate limit before refunding", async () => {
    rateLimitAllowed = false;

    await expect(refundTool("SUPERADMIN")({ orderId: "order-1" })).rejects.toThrow(/rate limit/);

    expect(refundOrders).not.toHaveBeenCalled();
  });
});
