import { McpServer } from "@modelcontextprotocol/server";
import { hasMcpScope } from "./shared";
import type { McpActor } from "./shared";
import { registerReadTools } from "./read-tools";
import {
  registerShopItemReadTools,
  registerShopStockTools,
} from "./shop-tools";
import {
  registerBudgetReadTools,
  registerBudgetWriteTools,
} from "./budget-tools";
import { registerShopCostWriteTools } from "./shop-cost-tools";
import {
  registerShopCategoryReadTools,
  registerShopCategoryWriteTools,
} from "./shop-category-tools";
import {
  registerShopPricingReadTools,
  registerShopPricingWriteTools,
} from "./shop-pricing-tools";
import { registerAriMoveTools } from "./ari-move-tools";
import { registerReinstateTools } from "./reinstate-tools";
import { registerWriteTools } from "./write-tools";

export function buildMcpServer(actor: McpActor): McpServer {
  const server = new McpServer({ name: "embassy-admin", version: "1.0.0" });

  if (hasMcpScope(actor, "admin:read")) {
    registerReadTools(server, actor);
    registerShopItemReadTools(server, actor);
    registerShopPricingReadTools(server, actor);
    registerShopCategoryReadTools(server, actor);
    registerBudgetReadTools(server, actor);
  }
  if (hasMcpScope(actor, "admin:write")) {
    registerWriteTools(server, actor);
    registerShopStockTools(server, actor);
    registerShopPricingWriteTools(server, actor);
    registerShopCostWriteTools(server, actor);
    registerShopCategoryWriteTools(server, actor);
    registerBudgetWriteTools(server, actor);
    registerReinstateTools(server, actor);
    registerAriMoveTools(server, actor);
  }

  return server;
}
