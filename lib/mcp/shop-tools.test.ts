import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { McpServer } from "@modelcontextprotocol/server";
import type { McpActor } from "./shared";

const auditLog = mock<(params: unknown) => Promise<undefined>>(async () => undefined);
mock.module("@/lib/audit", () => ({ auditLog }));

let storedItem: Record<string, unknown> | null = null;
let updateManyCount = 1;
const findItem = mock(async () => storedItem);
const updateManyItems = mock(async () => ({ count: updateManyCount }));
const createItem = mock(async (args: { data: Record<string, unknown> }) => ({
  id: "item-1",
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...args.data,
  regionPrices: [{ id: "row-1", shopItemId: "item-1", region: "in", price: 45, hidden: false }],
}));
mock.module("@/lib/prisma", () => ({
  prisma: {
    shopItem: { findUnique: findItem, updateMany: updateManyItems, create: createItem },
  },
}));

const revalidatePath = mock<(path: string) => undefined>(() => undefined);
mock.module("next/cache", () => ({ revalidatePath }));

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

const { registerShopItemReadTools, registerShopStockTools } = await import("./shop-tools");
const { registerWriteTools } = await import("./write-tools");

type Handler = (args: Record<string, unknown>) => Promise<{
  structuredContent: Record<string, unknown>;
}>;
type Definition = { inputSchema: { safeParse: (value: unknown) => { success: boolean } } };

function actorWith(role: McpActor["role"]): McpActor {
  return {
    userId: "admin-1",
    role,
    scopes: ["admin:read", "admin:write"],
    tokenId: "token-1",
    tokenName: "test",
    expiresAt: null,
  };
}

function capture(register: (server: McpServer, actor: McpActor) => void, role: McpActor["role"]) {
  const handlers = new Map<string, Handler>();
  const definitions = new Map<string, Definition>();
  const server = {
    registerTool(name: string, definition: Definition, callback: Handler) {
      handlers.set(name, callback);
      definitions.set(name, definition);
    },
  } as unknown as McpServer;
  register(server, actorWith(role));
  return { handlers, definitions };
}

function tool(
  register: (server: McpServer, actor: McpActor) => void,
  name: string,
  role: McpActor["role"] = "ADMIN",
) {
  const handler = capture(register, role).handlers.get(name);
  if (!handler) throw new Error(`${name} was not registered`);
  return handler;
}

beforeEach(() => {
  auditLog.mockClear();
  findItem.mockClear();
  updateManyItems.mockClear();
  createItem.mockClear();
  revalidatePath.mockClear();
  storedItem = { name: "Sticker", stock: 5 };
  updateManyCount = 1;
  rateLimitAllowed = true;
});

describe("get_shop_item", () => {
  test("returns the item with its order count", async () => {
    storedItem = {
      id: "item-1",
      name: "Sticker",
      isActive: false,
      regionPrices: [{ region: "us", price: null, hidden: true }],
      createdAt: new Date(0),
      updatedAt: new Date(0),
      _count: { shopOrders: 3 },
    };

    const result = await tool(registerShopItemReadTools, "get_shop_item")({ id: "item-1" });

    expect(result.structuredContent).toEqual({
      item: {
        id: "item-1",
        name: "Sticker",
        isActive: false,
        orderCount: 3,
        regionalPrices: [{ region: "us", price: null, hidden: true }],
        createdAt: "1970-01-01T00:00:00.000Z",
        updatedAt: "1970-01-01T00:00:00.000Z",
      },
    });
  });

  test("rejects a missing item", async () => {
    storedItem = null;

    await expect(tool(registerShopItemReadTools, "get_shop_item")({ id: "nope" })).rejects.toThrow(
      "That item no longer exists.",
    );
  });
});

describe("adjust_shop_item_stock", () => {
  const adjust = (role: McpActor["role"] = "ADMIN") =>
    tool(registerShopStockTools, "adjust_shop_item_stock", role);

  test("applies the delta through a guarded update, audits and revalidates", async () => {
    const result = await adjust()({ id: "item-1", delta: -2 });

    expect(result.structuredContent).toEqual({
      id: "item-1",
      name: "Sticker",
      previousStock: 5,
      stock: 3,
      before: { stock: 5 },
      after: { stock: 3 },
    });
    expect(updateManyItems).toHaveBeenCalledWith({
      where: { id: "item-1", stock: 5 },
      data: { stock: 3 },
    });
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "SHOP_ITEM_STOCK_ADJUSTED",
        actor: "admin-1",
        beforeValue: { stock: 5 },
        afterValue: { stock: 3 },
      }),
    );
    expect(revalidatePath).toHaveBeenCalledWith("/me/shop");
  });

  test("refuses a token whose owner is below admin", async () => {
    await expect(adjust("ORGANIZER")({ id: "item-1", delta: 1 })).rejects.toThrow(
      "You need admin access.",
    );

    expect(updateManyItems).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  test("refuses to go below zero", async () => {
    await expect(adjust()({ id: "item-1", delta: -6 })).rejects.toThrow(/only has 5/);

    expect(updateManyItems).not.toHaveBeenCalled();
  });

  test("refuses unlimited items", async () => {
    storedItem = { name: "Sticker", stock: null };

    await expect(adjust()({ id: "item-1", delta: 1 })).rejects.toThrow(/unlimited/);
  });

  test("reports a conflict when the stock changed between read and write", async () => {
    updateManyCount = 0;

    await expect(adjust()({ id: "item-1", delta: 1 })).rejects.toThrow(/changed by someone else/);

    expect(auditLog).not.toHaveBeenCalled();
  });

  test("stops at the write rate limit", async () => {
    rateLimitAllowed = false;

    await expect(adjust()({ id: "item-1", delta: 1 })).rejects.toThrow(/rate limit/);

    expect(findItem).not.toHaveBeenCalled();
  });

  test("input schema rejects a zero or fractional delta", () => {
    const { definitions } = capture(registerShopStockTools, "ADMIN");
    const schema = definitions.get("adjust_shop_item_stock")?.inputSchema;

    expect(schema?.safeParse({ id: "item-1", delta: 0 }).success).toBe(false);
    expect(schema?.safeParse({ id: "item-1", delta: 1.5 }).success).toBe(false);
    expect(schema?.safeParse({ id: "item-1", delta: 3 }).success).toBe(true);
  });
});

describe("shop item write tools", () => {
  const create = (role: McpActor["role"] = "ADMIN") =>
    tool(registerWriteTools, "create_shop_item", role);

  test("create stores pinned and active flags and revalidates", async () => {
    const result = await create()({
      name: "Sticker",
      price: 10,
      imageUrl: "https://example.com/sticker.png",
      isPinned: true,
    });

    expect(createItem).toHaveBeenCalledWith({
      data: expect.objectContaining({
        name: "Sticker",
        price: 10,
        stock: null,
        maxPerUser: -1,
        isActive: true,
        isPinned: true,
        imageUrl: "https://example.com/sticker.png",
      }),
      include: { regionPrices: true },
    });
    expect(result.structuredContent).toMatchObject({
      before: null,
      after: { id: "item-1" },
      item: {
        id: "item-1",
        isPinned: true,
        regionalPrices: [{ region: "in", price: 45, hidden: false }],
      },
    });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/shop");
  });

  test("create refuses a token whose owner is below admin", async () => {
    await expect(create("ORGANIZER")({ name: "Sticker", price: 10 })).rejects.toThrow(
      "You need admin access.",
    );

    expect(createItem).not.toHaveBeenCalled();
  });

  test("create rejects a blank name", async () => {
    await expect(create()({ name: "  ", price: 10 })).rejects.toThrow();

    expect(createItem).not.toHaveBeenCalled();
  });

  test("input schemas reject negative price or stock and non-http image urls", () => {
    const { definitions } = capture(registerWriteTools, "ADMIN");
    const schema = definitions.get("create_shop_item")?.inputSchema;
    const valid = { name: "Sticker", price: 1 };

    expect(schema?.safeParse(valid).success).toBe(true);
    expect(schema?.safeParse({ ...valid, price: -1 }).success).toBe(false);
    expect(schema?.safeParse({ ...valid, stock: -1 }).success).toBe(false);
    expect(schema?.safeParse({ ...valid, stock: null }).success).toBe(true);
    expect(schema?.safeParse({ ...valid, imageUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(schema?.safeParse({ ...valid, imageUrl: "data:image/png;base64,AAAA" }).success).toBe(
      false,
    );
    expect(schema?.safeParse({ ...valid, imageUrl: "http://example.com/a.png" }).success).toBe(
      true,
    );
  });

  test("input schemas validate regionalPrices against the region list", () => {
    const { definitions } = capture(registerWriteTools, "ADMIN");
    const valid = { name: "Sticker", price: 1 };

    for (const name of ["create_shop_item", "update_shop_item"]) {
      const schema = definitions.get(name)?.inputSchema;
      const base = name === "update_shop_item" ? { id: "item-1" } : valid;
      const withRows = (regionalPrices: unknown) => schema?.safeParse({ ...base, regionalPrices }).success;

      expect(withRows([{ region: "in", price: 45, hidden: false }])).toBe(true);
      expect(withRows([{ region: "us", price: null, hidden: true }])).toBe(true);
      expect(withRows([{ region: "mars", price: 1, hidden: false }])).toBe(false);
      expect(withRows([{ region: "in", price: -1, hidden: false }])).toBe(false);
      expect(withRows([{ region: "in", price: 1.5, hidden: false }])).toBe(false);
      expect(
        withRows([
          { region: "in", price: 1, hidden: false },
          { region: "in", price: 2, hidden: false },
        ]),
      ).toBe(false);
    }
  });
});
