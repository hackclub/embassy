import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { McpServer } from "@modelcontextprotocol/server";
import type { McpActor } from "./shared";

const auditLog = mock<(params: unknown) => Promise<undefined>>(async () => undefined);
mock.module("@/lib/audit", () => ({ auditLog }));

type StoredItem = { id: string; name: string; category: string | null; isActive: boolean };

let storedItems: StoredItem[] = [];
const findItems = mock(
  async (args: { where?: { category?: { equals: string } } }) => {
    const wanted = args.where?.category?.equals.toLowerCase();
    return storedItems.filter(
      (item) => wanted === undefined || item.category?.toLowerCase() === wanted,
    );
  },
);
const updateItems = mock(
  async (args: { where: { id: { in: string[] } }; data: { category: string | null } }) => {
    for (const item of storedItems) {
      if (args.where.id.in.includes(item.id)) item.category = args.data.category;
    }
    return { count: args.where.id.in.length };
  },
);
mock.module("@/lib/prisma", () => ({
  prisma: { shopItem: { findMany: findItems, updateMany: updateItems } },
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

const { registerShopCategoryReadTools, registerShopCategoryWriteTools } = await import(
  "./shop-category-tools"
);

type Handler = (args: Record<string, unknown>) => Promise<{
  structuredContent: Record<string, unknown>;
}>;

function tool(
  register: (server: McpServer, actor: McpActor) => void,
  name: string,
  role: McpActor["role"] = "ADMIN",
): Handler {
  const handlers = new Map<string, Handler>();
  const server = {
    registerTool(toolName: string, _definition: unknown, callback: Handler) {
      handlers.set(toolName, callback);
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
  const handler = handlers.get(name);
  if (!handler) throw new Error(`${name} was not registered`);
  return handler;
}

beforeEach(() => {
  auditLog.mockClear();
  updateItems.mockClear();
  revalidatePath.mockClear();
  storedItems = [
    { id: "a", name: "Big sticker", category: "Stickers", isActive: true },
    { id: "b", name: "Small sticker", category: "stickers", isActive: false },
    { id: "c", name: "Passport", category: "passport", isActive: true },
    { id: "d", name: "Mystery", category: null, isActive: true },
  ];
});

describe("list_shop_categories", () => {
  test("counts items and active items per category, uncategorised last", async () => {
    const result = await tool(registerShopCategoryReadTools, "list_shop_categories")({});
    expect(result.structuredContent.categories).toEqual([
      { category: "passport", itemCount: 1, activeCount: 1 },
      { category: "stickers", itemCount: 1, activeCount: 0 },
      { category: "Stickers", itemCount: 1, activeCount: 1 },
      { category: null, itemCount: 1, activeCount: 1 },
    ]);
  });
});

describe("rename_shop_category", () => {
  test("merges case variants into one category and audits it", async () => {
    const result = await tool(registerShopCategoryWriteTools, "rename_shop_category")({
      from: "stickers",
      to: "Stickers",
    });
    expect(result.structuredContent).toMatchObject({
      changed: true,
      dryRun: false,
      to: "Stickers",
      items: [{ id: "b", name: "Small sticker", before: "stickers" }],
    });
    expect(storedItems.map((item) => item.category)).toEqual([
      "Stickers",
      "Stickers",
      "passport",
      null,
    ]);
    expect(auditLog).toHaveBeenCalledTimes(1);
    expect(revalidatePath).toHaveBeenCalled();
  });

  test("dryRun previews without writing", async () => {
    const result = await tool(registerShopCategoryWriteTools, "rename_shop_category")({
      from: "STICKERS",
      to: "Swag",
      dryRun: true,
    });
    expect(result.structuredContent).toMatchObject({ changed: true, dryRun: true });
    expect(result.structuredContent.items).toHaveLength(2);
    expect(updateItems).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  test("a blank target clears the category", async () => {
    await tool(registerShopCategoryWriteTools, "rename_shop_category")({
      from: "passport",
      to: "  ",
    });
    expect(storedItems.find((item) => item.id === "c")?.category).toBeNull();
  });

  test("an unknown category changes nothing", async () => {
    const result = await tool(registerShopCategoryWriteTools, "rename_shop_category")({
      from: "hats",
      to: "Caps",
    });
    expect(result.structuredContent).toMatchObject({ changed: false, items: [] });
    expect(updateItems).not.toHaveBeenCalled();
  });

  test("organizers can't rename categories", async () => {
    const rename = tool(registerShopCategoryWriteTools, "rename_shop_category", "ORGANIZER");
    await expect(rename({ from: "stickers", to: "Swag" })).rejects.toThrow(/admin access/);
    expect(updateItems).not.toHaveBeenCalled();
  });
});
