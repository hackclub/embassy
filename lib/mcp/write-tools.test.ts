import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { McpServer } from "@modelcontextprotocol/server";
import type { McpActor } from "./shared";

const auditLog = mock<(params: unknown) => Promise<undefined>>(async () => undefined);
mock.module("@/lib/audit", () => ({ auditLog }));

let storedItem: { name: string; isPinned: boolean } | null = null;
let updateManyCount = 1;
const findItem = mock(async () => storedItem);
const updateManyItems = mock(async () => ({ count: updateManyCount }));
mock.module("@/lib/prisma", () => ({
  prisma: { shopItem: { findUnique: findItem, updateMany: updateManyItems } },
}));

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

function pinTool(role: McpActor["role"]) {
  let handler: ((args: { id: string; isPinned: boolean }) => Promise<ToolResult>) | undefined;
  const server = {
    registerTool(name: string, _definition: unknown, callback: typeof handler) {
      if (name === "set_shop_item_pinned") handler = callback;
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
  if (!handler) throw new Error("set_shop_item_pinned was not registered");
  return handler;
}

beforeEach(() => {
  auditLog.mockClear();
  findItem.mockClear();
  updateManyItems.mockClear();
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
