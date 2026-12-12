import type { McpServer } from "@modelcontextprotocol/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { hasRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { RATE_LIMITS, rateLimitIdentifier } from "@/lib/rate-limit";
import { adjustShopItemStock } from "@/lib/services/shop-stock-admin.service";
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

export function registerShopItemReadTools(
  server: McpServer,
  actor: McpActor,
): void {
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

export function registerShopStockTools(
  server: McpServer,
  actor: McpActor,
): void {
  requireMcpScope(actor, "admin:write");

  server.registerTool(
    "adjust_shop_item_stock",
    {
      description:
        "Add or remove units from a shop item's stock with a signed delta. Refuses unlimited items and results below zero.",
      inputSchema: z.object({
        id: z.string().min(1),
        delta: z.int().refine((value) => value !== 0),
      }),
    },
    async ({ id, delta }) => {
      const limit = await rateLimitIdentifier(
        actor.tokenId,
        RATE_LIMITS.mcpWrite,
      );
      if (!limit.allowed)
        throw new Error("Write rate limit exceeded. Try again shortly.");
      assertAdminActor(actor);

      const result = await adjustShopItemStock(
        { id: actor.userId, role: actor.role },
        id,
        delta,
      );
      revalidateShopPaths();

      return toolResult({
        ...result,
        before: { stock: result.previousStock },
        after: { stock: result.stock },
      });
    },
  );
}
