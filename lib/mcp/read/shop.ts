import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ShopOrderStatus } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { toRegionRows } from "@/lib/shop-region-input";
import { iso, page, pageArgs, toolResult } from "../shared";

const pageFields = {
  limit: z.number().int().min(1).max(100).default(20),
  offset: z.number().int().min(0).default(0),
};

export function registerShopReadTools(server: McpServer): void {
  server.registerTool(
    "list_shop_items",
    {
      description: "List shop items with price, regional price overrides, stock, visibility and order counts.",
      inputSchema: z.object({
        active: z.boolean().optional(),
        ...pageFields,
      }),
    },
    async ({ active, limit, offset }) => {
      const where: Prisma.ShopItemWhereInput = {};
      if (active !== undefined) where.isActive = active;

      const { take, skip } = pageArgs(limit, offset);
      const [rows, total] = await Promise.all([
        prisma.shopItem.findMany({
          where,
          orderBy: { createdAt: "desc" },
          take,
          skip,
          select: {
            id: true,
            name: true,
            description: true,
            imageUrl: true,
            price: true,
            category: true,
            stock: true,
            maxPerUser: true,
            isActive: true,
            isPinned: true,
            regionPrices: { select: { region: true, price: true, hidden: true } },
            createdAt: true,
            updatedAt: true,
            _count: { select: { shopOrders: true } },
          },
        }),
        prisma.shopItem.count({ where }),
      ]);

      const items = rows.map(({ regionPrices, ...row }) => ({
        ...row,
        regionalPrices: toRegionRows(regionPrices),
        createdAt: iso(row.createdAt),
        updatedAt: iso(row.updatedAt),
      }));
      return toolResult(page(items, total, limit, offset));
    },
  );

  server.registerTool(
    "list_shop_orders",
    {
      description: "List shop orders with item, quantity, credits spent and status.",
      inputSchema: z.object({
        userId: z.string().min(1).optional(),
        itemId: z.string().min(1).optional(),
        status: z.enum(ShopOrderStatus).optional(),
        ...pageFields,
      }),
    },
    async ({ userId, itemId, status, limit, offset }) => {
      const where: Prisma.ShopOrderWhereInput = {};
      if (userId) where.userId = userId;
      if (itemId) where.itemId = itemId;
      if (status) where.status = status;

      const { take, skip } = pageArgs(limit, offset);
      const [rows, total] = await Promise.all([
        prisma.shopOrder.findMany({
          where,
          orderBy: { createdAt: "desc" },
          take,
          skip,
          select: {
            id: true,
            userId: true,
            user: { select: { displayName: true } },
            itemId: true,
            item: { select: { name: true } },
            quantity: true,
            creditsSpent: true,
            status: true,
            createdAt: true,
            fulfilledAt: true,
            cancelledAt: true,
            batchId: true,
          },
        }),
        prisma.shopOrder.count({ where }),
      ]);

      const items = rows.map((row) => ({
        id: row.id,
        userId: row.userId,
        displayName: row.user.displayName,
        itemId: row.itemId,
        itemName: row.item.name,
        quantity: row.quantity,
        creditsSpent: row.creditsSpent,
        status: row.status,
        createdAt: iso(row.createdAt),
        fulfilledAt: iso(row.fulfilledAt),
        cancelledAt: iso(row.cancelledAt),
        batchId: row.batchId,
      }));
      return toolResult(page(items, total, limit, offset));
    },
  );
}
