import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { McpServer } from "@modelcontextprotocol/server";
import type { McpActor } from "./shared";

const auditLog = mock<(params: unknown) => Promise<undefined>>(
  async () => undefined,
);
mock.module("@/lib/audit", () => ({ auditLog }));

type RegionRow = {
  region: string;
  price: number | null;
  hidden: boolean;
  costCents: number | null;
};
type StoredItem = {
  id: string;
  name: string;
  price: number;
  stock: number | null;
  isActive: boolean;
  isPinned: boolean;
  costCents: number | null;
  sourcingUrl: string | null;
  sourcingNotes: string | null;
  separateQueue: boolean;
  regionPrices: RegionRow[];
};

let storedItems: StoredItem[] = [];
const findItem = mock(
  async (args: { where: { id: string } }) =>
    storedItems.find((item) => item.id === args.where.id) ?? null,
);
const findItems = mock(async () => storedItems);
const updateItem = mock(
  async (args: { where: { id: string }; data: Record<string, unknown> }) => ({
    ...storedItems.find((item) => item.id === args.where.id),
    ...args.data,
  }),
);
mock.module("@/lib/prisma", () => ({
  prisma: {
    shopItem: { findUnique: findItem, findMany: findItems, update: updateItem },
  },
}));

const revalidatePath = mock<(path: string) => undefined>(() => undefined);
mock.module("next/cache", () => ({ revalidatePath }));

const realRateLimit = await import("@/lib/rate-limit");
mock.module("@/lib/rate-limit", () => ({
  ...realRateLimit,
  rateLimitIdentifier: async () => ({
    allowed: true,
    remaining: 0,
    resetTime: Date.now() + 60_000,
    totalRequests: 1,
  }),
}));

const { registerShopCostWriteTools } = await import("./shop-cost-tools");
const { registerShopPricingReadTools } = await import("./shop-pricing-tools");

type Handler = (args: Record<string, unknown>) => Promise<{
  structuredContent: Record<string, unknown>;
}>;
type Definition = {
  inputSchema: { safeParse: (value: unknown) => { success: boolean } };
};

function capture(
  register: (server: McpServer, actor: McpActor) => void,
  role: McpActor["role"],
) {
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
    price: 10,
    stock: null,
    isActive: true,
    isPinned: false,
    costCents: 300,
    sourcingUrl: null,
    sourcingNotes: null,
    separateQueue: false,
    regionPrices: [{ region: "gb", price: 12, hidden: false, costCents: 400 }],
    ...overrides,
  };
}

beforeEach(() => {
  auditLog.mockClear();
  updateItem.mockClear();
  revalidatePath.mockClear();
  storedItems = [item()];
});

describe("list_shop_pricing costs", () => {
  test("includes cost, sourcing, queue, region cost and ceiling flags", async () => {
    storedItems = [
      item({
        costCents: 600,
        sourcingUrl: "https://example.com/buy",
        separateQueue: true,
        regionPrices: [
          { region: "gb", price: null, hidden: false, costCents: 200 },
        ],
      }),
    ];
    const result = await tool(
      registerShopPricingReadTools,
      "list_shop_pricing",
    )({});
    const [first] = result.structuredContent.items as {
      costCents: number;
      sourcingUrl: string;
      separateQueue: boolean;
      overZineCeiling: boolean;
      regions: {
        region: string;
        costOverride: number | null;
        effectiveCostCents: number | null;
      }[];
    }[];
    expect(first?.costCents).toBe(600);
    expect(first?.sourcingUrl).toBe("https://example.com/buy");
    expect(first?.separateQueue).toBe(true);
    expect(first?.overZineCeiling).toBe(true);
    expect(first?.regions.find((row) => row.region === "gb")).toMatchObject({
      costOverride: 200,
      effectiveCostCents: 200,
    });
    expect(first?.regions.find((row) => row.region === "us")).toMatchObject({
      costOverride: null,
      effectiveCostCents: 600,
    });
  });
});

describe("set_shop_item_cost", () => {
  test("writes the cost, link and queue flag and reports before and after", async () => {
    const result = await tool(
      registerShopCostWriteTools,
      "set_shop_item_cost",
    )({
      id: "item-1",
      costCents: 250,
      sourcingUrl: "https://example.com/buy",
      separateQueue: true,
    });
    expect(updateItem.mock.calls[0]?.[0].data).toMatchObject({
      costCents: 250,
      sourcingUrl: "https://example.com/buy",
      separateQueue: true,
    });
    expect(result.structuredContent).toMatchObject({
      changed: true,
      dryRun: false,
      before: { costCents: 300, separateQueue: false },
      after: {
        costCents: 250,
        separateQueue: true,
        sourcingUrl: "https://example.com/buy",
      },
    });
    expect(revalidatePath).toHaveBeenCalled();
  });

  test("dryRun previews without writing", async () => {
    const result = await tool(
      registerShopCostWriteTools,
      "set_shop_item_cost",
    )({
      id: "item-1",
      costCents: null,
      dryRun: true,
    });
    expect(updateItem).not.toHaveBeenCalled();
    expect(result.structuredContent).toMatchObject({
      changed: true,
      dryRun: true,
      after: { costCents: null },
    });
  });

  test("does not write when nothing changes", async () => {
    const result = await tool(
      registerShopCostWriteTools,
      "set_shop_item_cost",
    )({
      id: "item-1",
      costCents: 300,
    });
    expect(updateItem).not.toHaveBeenCalled();
    expect(result.structuredContent.changed).toBe(false);
  });

  test("refuses an owner below admin and a missing item", async () => {
    await expect(
      tool(
        registerShopCostWriteTools,
        "set_shop_item_cost",
        "PARTICIPANT",
      )({ id: "item-1", costCents: 1 }),
    ).rejects.toThrow();
    await expect(
      tool(
        registerShopCostWriteTools,
        "set_shop_item_cost",
      )({ id: "missing", costCents: 1 }),
    ).rejects.toThrow("no longer exists");
  });

  test("the schema needs a change, a non-negative cost and an https link", () => {
    const { definitions } = capture(registerShopCostWriteTools, "ADMIN");
    const schema = definitions.get("set_shop_item_cost")?.inputSchema;
    expect(schema?.safeParse({ id: "item-1" }).success).toBe(false);
    expect(schema?.safeParse({ id: "item-1", costCents: -1 }).success).toBe(
      false,
    );
    expect(
      schema?.safeParse({ id: "item-1", sourcingUrl: "http://example.com" })
        .success,
    ).toBe(false);
    expect(schema?.safeParse({ id: "item-1", costCents: 0 }).success).toBe(
      true,
    );
  });
});

describe("set_shop_item_region_cost", () => {
  test("sets one region cost and keeps its price and the other regions", async () => {
    storedItems = [
      item({
        regionPrices: [
          { region: "gb", price: 12, hidden: false, costCents: 400 },
          { region: "in", price: 5, hidden: false, costCents: null },
        ],
      }),
    ];
    const result = await tool(
      registerShopCostWriteTools,
      "set_shop_item_region_cost",
    )({
      id: "item-1",
      region: "in",
      costCents: 150,
    });
    const rows = (
      updateItem.mock.calls[0]?.[0].data as {
        regionPrices: { create: RegionRow[] };
      }
    ).regionPrices.create;
    expect(rows.find((row) => row.region === "in")).toMatchObject({
      price: 5,
      costCents: 150,
    });
    expect(rows.find((row) => row.region === "gb")).toMatchObject({
      price: 12,
      costCents: 400,
    });
    expect(result.structuredContent).toMatchObject({
      changed: true,
      after: {
        regionCosts: [
          { region: "gb", costCents: 400 },
          { region: "in", costCents: 150 },
        ],
      },
    });
  });

  test("null clears the override and dryRun does not write", async () => {
    const dry = await tool(
      registerShopCostWriteTools,
      "set_shop_item_region_cost",
    )({
      id: "item-1",
      region: "gb",
      costCents: null,
      dryRun: true,
    });
    expect(updateItem).not.toHaveBeenCalled();
    expect(dry.structuredContent).toMatchObject({
      changed: true,
      after: { regionCosts: [] },
    });

    await tool(
      registerShopCostWriteTools,
      "set_shop_item_region_cost",
    )({
      id: "item-1",
      region: "gb",
      costCents: null,
    });
    const rows = (
      updateItem.mock.calls[0]?.[0].data as {
        regionPrices: { create: RegionRow[] };
      }
    ).regionPrices.create;
    expect(rows.find((row) => row.region === "gb")).toMatchObject({
      price: 12,
      costCents: null,
    });
  });
});
