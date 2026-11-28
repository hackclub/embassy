import type { McpServer } from "@modelcontextprotocol/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auditLog } from "@/lib/audit";
import { hasRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { RATE_LIMITS, rateLimitIdentifier } from "@/lib/rate-limit";
import { toRegionRows } from "@/lib/shop-region-input";
import { iso, requireMcpScope, toolResult } from "./shared";
import type { McpActor } from "./shared";

export function revalidateShopPaths(): void {
  try {
    revalidatePath("/admin/shop");
    revalidatePath("/me/shop");
  } catch {
    // outside a next request (tests, scripts) there is no cache to refresh
  }
}

function assertAdminActor(actor: McpActor): void {
  if (!hasRole(actor.role, "ADMIN")) throw new Error("You need admin access.");
}

export function registerShopItemReadTools(server: McpServer, actor: McpActor): void {
  requireMcpScope(actor, "admin:read");

  server.registerTool(
    "get_shop_item",
    {
      description: "Get one shop item, active or hidden, with order counts.",
      inputSchema: z.object({ id: z.string().min(1) }),
    },
    async ({ id }) => {
      const item = await prisma.shopItem.findUnique({
        where: { id },
        include: {
          regionPrices: { select: { region: true, price: true, hidden: true } },
          _count: { select: { shopOrders: true } },
        },
      });
      if (!item) throw new Error("That item no longer exists.");
      const { _count: counts, regionPrices, ...fields } = item;
      return toolResult({
        item: {
          ...fields,
          orderCount: counts.shopOrders,
          regionalPrices: toRegionRows(regionPrices),
          createdAt: iso(item.createdAt),
          updatedAt: iso(item.updatedAt),
        },
      });
    },
  );
}

export function registerShopStockTools(server: McpServer, actor: McpActor): void {
  requireMcpScope(actor, "admin:write");

  server.registerTool(
    "adjust_shop_item_stock",
    {
      description:
        "Add or remove units from a shop item's stock with a signed delta. Refuses unlimited items and results below zero.",
      inputSchema: z.object({ id: z.string().min(1), delta: z.int().refine((value) => value !== 0) }),
    },
    async ({ id, delta }) => {
      const limit = await rateLimitIdentifier(actor.tokenId, RATE_LIMITS.mcpWrite);
      if (!limit.allowed) throw new Error("Write rate limit exceeded. Try again shortly.");
      assertAdminActor(actor);

      const current = await prisma.shopItem.findUnique({
        where: { id },
        select: { name: true, stock: true },
      });
      if (!current) throw new Error("That item no longer exists.");
      if (current.stock === null || current.stock < 0) {
        throw new Error(
          `"${current.name}" has unlimited stock. Use update_shop_item to set a finite stock first.`,
        );
      }
      const nextStock = current.stock + delta;
      if (nextStock < 0) {
        throw new Error(`"${current.name}" only has ${current.stock} in stock.`);
      }

      const won = await prisma.shopItem.updateMany({
        where: { id, stock: current.stock },
        data: { stock: nextStock },
      });
      if (won.count === 0) {
        throw new Error(
          `"${current.name}" was changed by someone else while you were looking. Check its stock and try again.`,
        );
      }

      await auditLog({
        entityType: "ShopItem",
        entityId: id,
        action: "SHOP_ITEM_STOCK_ADJUSTED",
        actor: actor.userId,
        actorType: "ADMIN",
        beforeValue: { stock: current.stock },
        afterValue: { stock: nextStock },
        description: `Adjusted stock of shop item "${current.name}" by ${delta}`,
      });
      revalidateShopPaths();

      return toolResult({
        id,
        name: current.name,
        previousStock: current.stock,
        stock: nextStock,
        before: { stock: current.stock },
        after: { stock: nextStock },
      });
    },
  );
}
