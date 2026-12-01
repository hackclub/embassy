import { describe, expect, test } from "bun:test";
import type { McpServer } from "@modelcontextprotocol/server";
import type { McpActor, McpScope } from "./shared";
import { registerReadTools } from "./read-tools";
import { registerWriteTools } from "./write-tools";
import { registerBudgetReadTools, registerBudgetWriteTools } from "./budget-tools";
import { registerShopCostWriteTools } from "./shop-cost-tools";
import { registerShopCategoryReadTools, registerShopCategoryWriteTools } from "./shop-category-tools";
import { registerShopPricingReadTools, registerShopPricingWriteTools } from "./shop-pricing-tools";

function captureTools() {
  const names: string[] = [];
  const server = {
    registerTool(name: string) {
      names.push(name);
    },
  } as unknown as McpServer;
  return { server, names };
}

function actor(scopes: McpScope[]): McpActor {
  return {
    userId: "admin-1",
    role: "ADMIN",
    scopes,
    tokenId: "token-1",
    tokenName: "test",
    expiresAt: null,
  };
}

describe("MCP tool scopes", () => {
  test("a read token gets the read tools and none of the write tools", () => {
    const read = captureTools();
    registerReadTools(read.server, actor(["admin:read"]));
    expect(read.names).toContain("list_shop_items");
    expect(read.names).toContain("get_passport_order");
    expect(read.names).toContain("get_shop_order");
    expect(read.names).not.toContain("create_shop_item");

    const write = captureTools();
    expect(() =>
      registerWriteTools(write.server, actor(["admin:read"])),
    ).toThrow(/admin:write/);
    expect(write.names).toEqual([]);
  });

  test("a write token gets the shop mutations in addition to reads", () => {
    const write = captureTools();
    registerWriteTools(write.server, actor(["admin:read", "admin:write"]));

    expect(write.names).toEqual([
      "create_shop_item",
      "update_shop_item",
      "set_shop_item_active",
      "set_shop_item_pinned",
      "delete_shop_item",
      "refund_shop_order",
    ]);
  });

  test("pricing and budget tools are registered by scope", () => {
    const read = captureTools();
    registerShopPricingReadTools(read.server, actor(["admin:read"]));
    registerShopCategoryReadTools(read.server, actor(["admin:read"]));
    registerBudgetReadTools(read.server, actor(["admin:read"]));
    expect(read.names).toEqual(["list_shop_pricing", "list_shop_categories", "get_budget_overview", "list_budget_entries"]);

    const write = captureTools();
    registerShopPricingWriteTools(write.server, actor(["admin:write"]));
    registerShopCostWriteTools(write.server, actor(["admin:write"]));
    registerShopCategoryWriteTools(write.server, actor(["admin:write"]));
    registerBudgetWriteTools(write.server, actor(["admin:write"]));
    expect(write.names).toEqual([
      "set_shop_item_price",
      "set_shop_item_region_price",
      "set_shop_item_region_prices",
      "bulk_update_shop_prices",
      "set_shop_item_cost",
      "set_shop_item_region_cost",
      "rename_shop_category",
      "add_budget_entry",
      "set_budget_entry_category",
      "set_budget_entry_excluded",
      "delete_manual_budget_entry",
      "set_budget_order_excluded",
      "sync_budget",
    ]);
  });

  test("a write-only token cannot register the read tools", () => {
    const read = captureTools();
    expect(() =>
      registerReadTools(read.server, actor(["admin:write"])),
    ).toThrow(/admin:read/);
    expect(read.names).toEqual([]);
  });
});
