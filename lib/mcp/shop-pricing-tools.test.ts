import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { McpServer } from "@modelcontextprotocol/server";
import type { McpActor } from "./shared";

const auditLog = mock<(params: unknown) => Promise<undefined>>(async () => undefined);
mock.module("@/lib/audit", () => ({ auditLog }));

type StoredItem = {
  id: string;
  name: string;
  price: number;
  stock: number | null;
  isActive: boolean;
  isPinned: boolean;
  regionPrices: { region: string; price: number | null; hidden: boolean }[];
};

let storedItems: StoredItem[] = [];
const findItem = mock(async (args: { where: { id: string } }) =>
  storedItems.find((item) => item.id === args.where.id) ?? null,
);
const findItems = mock(async (args?: { where?: { id?: { in: string[] } } }) => {
  const ids = args?.where?.id?.in;
  return storedItems.filter((item) => !ids || ids.includes(item.id));
});
const updateItem = mock(async (args: { where: { id: string }; data: Record<string, unknown> }) => ({
  ...storedItems.find((item) => item.id === args.where.id),
  ...args.data,
}));
mock.module("@/lib/prisma", () => ({
  prisma: { shopItem: { findUnique: findItem, findMany: findItems, update: updateItem } },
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

const { registerShopPricingReadTools, registerShopPricingWriteTools } = await import(
  "./shop-pricing-tools"
);

type Handler = (args: Record<string, unknown>) => Promise<{
  structuredContent: Record<string, unknown>;
}>;
type Definition = { inputSchema: { safeParse: (value: unknown) => { success: boolean } } };

function capture(register: (server: McpServer, actor: McpActor) => void, role: McpActor["role"]) {
  const handlers = new Map<string, Handler>();
  const definitions = new Map<string, Definition>();
  const server = {
    registerTool(name: string, definition: Definition, callback: Handler) {
      handlers.set(name, callback);
      definitions.set(name, definition);
    },
  } as unknown as McpServer;
  register(server, {
    userId: "admin-1",
    role,
    scopes: ["admin:read", "admin:write"],
    tokenId: "token-1",
    tokenName: "test",
    expiresAt: null,
  });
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

function item(overrides: Partial<StoredItem> = {}): StoredItem {
  return {
    id: "item-1",
    name: "Sticker",
    price: 25,
    stock: null,
    isActive: true,
    isPinned: false,
    regionPrices: [{ region: "in", price: 12, hidden: false }],
    ...overrides,
  };
}

beforeEach(() => {
  auditLog.mockClear();
  findItem.mockClear();
  findItems.mockClear();
  updateItem.mockClear();
  revalidatePath.mockClear();
  storedItems = [item()];
  rateLimitAllowed = true;
});

describe("list_shop_pricing", () => {
  test("returns every region with the override and the effective price", async () => {
    storedItems = [
      item({
        regionPrices: [
          { region: "in", price: 12, hidden: false },
          { region: "ca", price: null, hidden: true },
        ],
      }),
    ];

    const result = await tool(registerShopPricingReadTools, "list_shop_pricing")({});
    const [first] = result.structuredContent.items as {
      basePrice: number;
      regions: { region: string; override: number | null; hidden: boolean; effectivePrice: number | null }[];
    }[];

    expect(first?.basePrice).toBe(25);
    expect(first?.regions).toHaveLength(7);
    expect(first?.regions.find((row) => row.region === "in")).toMatchObject({
      region: "in",
      override: 12,
      hidden: false,
      effectivePrice: 12,
    });
    expect(first?.regions.find((row) => row.region === "ca")).toMatchObject({
      region: "ca",
      override: null,
      hidden: true,
      effectivePrice: null,
    });
    expect(first?.regions.find((row) => row.region === "us")?.effectivePrice).toBe(25);
  });
});

describe("set_shop_item_price", () => {
  const setPrice = (role: McpActor["role"] = "ADMIN") =>
    tool(registerShopPricingWriteTools, "set_shop_item_price", role);

  test("writes the new base price and reports before and after", async () => {
    const result = await setPrice()({ id: "item-1", price: 30 });

    expect(result.structuredContent).toMatchObject({
      changed: true,
      before: { price: 25 },
      after: { price: 30 },
    });
    expect(updateItem).toHaveBeenCalledTimes(1);
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "SHOP_ITEM_UPDATED" }));
    expect(revalidatePath).toHaveBeenCalledWith("/admin/shop");
    expect(revalidatePath).toHaveBeenCalledWith("/me/shop");
  });

  test("does not write when the price already matches", async () => {
    const result = await setPrice()({ id: "item-1", price: 25 });

    expect(result.structuredContent).toMatchObject({ changed: false });
    expect(updateItem).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("refuses an owner below admin and a missing item", async () => {
    await expect(setPrice("ORGANIZER")({ id: "item-1", price: 30 })).rejects.toThrow(
      "You need admin access.",
    );
    await expect(setPrice()({ id: "nope", price: 30 })).rejects.toThrow(
      "That item no longer exists.",
    );
    expect(updateItem).not.toHaveBeenCalled();
  });

  test("stops at the write rate limit", async () => {
    rateLimitAllowed = false;

    await expect(setPrice()({ id: "item-1", price: 30 })).rejects.toThrow(/rate limit/);
    expect(findItem).not.toHaveBeenCalled();
  });

  test("the schema refuses negative or fractional prices", () => {
    const schema = capture(registerShopPricingWriteTools, "ADMIN").definitions.get(
      "set_shop_item_price",
    )?.inputSchema;

    expect(schema?.safeParse({ id: "a", price: -1 }).success).toBe(false);
    expect(schema?.safeParse({ id: "a", price: 1.5 }).success).toBe(false);
    expect(schema?.safeParse({ id: "a", price: 0 }).success).toBe(true);
  });
});

describe("set_shop_item_region_price", () => {
  const setRegion = () => tool(registerShopPricingWriteTools, "set_shop_item_region_price");

  test("sets an override for a new region and keeps the others", async () => {
    const result = await setRegion()({ id: "item-1", region: "gb", price: 20 });

    expect(result.structuredContent).toMatchObject({
      changed: true,
      after: {
        regionalPrices: [
          { region: "gb", price: 20, hidden: false },
          { region: "in", price: 12, hidden: false },
        ],
      },
    });
  });

  test("hiding keeps the existing override price", async () => {
    const result = await setRegion()({ id: "item-1", region: "in", hidden: true });

    expect(result.structuredContent).toMatchObject({
      after: { regionalPrices: [{ region: "in", price: 12, hidden: true }] },
    });
  });

  test("clear removes the row", async () => {
    const result = await setRegion()({ id: "item-1", region: "in", clear: true });

    expect(result.structuredContent).toMatchObject({
      before: { regionalPrices: [{ region: "in", price: 12, hidden: false }] },
      after: { regionalPrices: [] },
    });
    expect(updateItem).toHaveBeenCalledTimes(1);
  });

  test("a null price with no hidden flag also drops the row", async () => {
    const result = await setRegion()({ id: "item-1", region: "in", price: null });

    expect(result.structuredContent).toMatchObject({ after: { regionalPrices: [] } });
  });

  test("the schema needs one change and refuses unknown regions and negatives", () => {
    const schema = capture(registerShopPricingWriteTools, "ADMIN").definitions.get(
      "set_shop_item_region_price",
    )?.inputSchema;

    expect(schema?.safeParse({ id: "a", region: "in" }).success).toBe(false);
    expect(schema?.safeParse({ id: "a", region: "mars", price: 1 }).success).toBe(false);
    expect(schema?.safeParse({ id: "a", region: "in", price: -3 }).success).toBe(false);
    expect(schema?.safeParse({ id: "a", region: "in", clear: true, price: 3 }).success).toBe(false);
    expect(schema?.safeParse({ id: "a", region: "in", price: null }).success).toBe(true);
    expect(schema?.safeParse({ id: "a", region: "in", clear: true }).success).toBe(true);
  });
});

describe("set_shop_item_region_prices", () => {
  const replace = () => tool(registerShopPricingWriteTools, "set_shop_item_region_prices");

  test("replaces the whole set and drops blank rows", async () => {
    const result = await replace()({
      id: "item-1",
      regionalPrices: [
        { region: "us", price: null, hidden: false },
        { region: "au", price: 30, hidden: false },
        { region: "eu", price: null, hidden: true },
      ],
    });

    expect(result.structuredContent).toMatchObject({
      changed: true,
      after: {
        regionalPrices: [
          { region: "eu", price: null, hidden: true },
          { region: "au", price: 30, hidden: false },
        ],
      },
    });
    const call = updateItem.mock.calls[0]?.[0];
    expect(call?.data.regionPrices).toMatchObject({ deleteMany: {} });
  });

  test("an empty list clears every override", async () => {
    const result = await replace()({ id: "item-1", regionalPrices: [] });

    expect(result.structuredContent).toMatchObject({ after: { regionalPrices: [] } });
  });
});

describe("bulk_update_shop_prices", () => {
  const bulk = () => tool(registerShopPricingWriteTools, "bulk_update_shop_prices");

  beforeEach(() => {
    storedItems = [item(), item({ id: "item-2", name: "Hoodie", price: 150, regionPrices: [] })];
  });

  test("dryRun returns before and after without writing", async () => {
    const result = await bulk()({
      updates: [
        { id: "item-1", base: { percent: -10 } },
        { id: "item-2", regions: { in: { percent: -50 } } },
      ],
      dryRun: true,
    });

    expect(result.structuredContent).toMatchObject({ dryRun: true, changedCount: 2 });
    const results = result.structuredContent.results as {
      before: { price: number };
      after: { price: number; regionalPrices: unknown[] };
    }[];
    expect(results[0]?.before.price).toBe(25);
    expect(results[0]?.after.price).toBe(23);
    expect(results[1]?.after.regionalPrices).toEqual([{ region: "in", price: 75, hidden: false }]);
    expect(updateItem).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  test("writes every changed item and skips unchanged ones", async () => {
    const result = await bulk()({
      updates: [
        { id: "item-1", base: { price: 25 } },
        { id: "item-2", base: { price: 100 } },
      ],
      dryRun: false,
    });

    expect(result.structuredContent).toMatchObject({ dryRun: false, changedCount: 1 });
    expect(updateItem).toHaveBeenCalledTimes(1);
    expect(revalidatePath).toHaveBeenCalledWith("/admin/shop");
  });

  test("refuses unknown ids before writing anything", async () => {
    await expect(
      bulk()({
        updates: [
          { id: "item-1", base: { price: 1 } },
          { id: "ghost", base: { price: 1 } },
        ],
        dryRun: false,
      }),
    ).rejects.toThrow(/Unknown item ids: ghost/);

    expect(updateItem).not.toHaveBeenCalled();
  });

  test("refuses the same item twice", async () => {
    await expect(
      bulk()({
        updates: [
          { id: "item-1", base: { price: 1 } },
          { id: "item-1", base: { price: 2 } },
        ],
        dryRun: true,
      }),
    ).rejects.toThrow(/only appear once/);
  });
});

describe("registration", () => {
  test("write tools need the write scope", () => {
    const server = { registerTool() {} } as unknown as McpServer;
    expect(() =>
      registerShopPricingWriteTools(server, {
        userId: "a",
        role: "ADMIN",
        scopes: ["admin:read"],
        tokenId: "t",
        tokenName: "t",
        expiresAt: null,
      }),
    ).toThrow(/admin:write/);
  });
});
