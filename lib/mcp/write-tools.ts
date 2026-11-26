import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ShopItem } from "@/generated/prisma/client";
import { auditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { RATE_LIMITS, rateLimitIdentifier } from "@/lib/rate-limit";
import { refundOrders } from "@/lib/services/fulfillment.service";
import {
  createShopItem,
  deleteShopItem,
  setShopItemActive,
  setShopItemPinned,
  ShopAdminError,
  updateShopItem,
} from "@/lib/services/shop-admin.service";
import type { ShopAdminActor } from "@/lib/services/shop-admin.service";
import { isSuperadminActor, iso, requireMcpScope, toolResult } from "./shared";
import type { McpActor } from "./shared";

const optionalItemFields = {
  description: z.string().nullable().optional(),
  imageUrl: z.string().nullable().optional(),
  category: z.string().nullable().optional(),
  stock: z.int().min(-1).nullable().optional(),
  maxPerUser: z.int().min(-1).optional(),
  grantAmountDollars: z.int().min(1).nullable().optional(),
  isActive: z.boolean().optional(),
};

const createItemSchema = z.object({
  name: z.string(),
  price: z.int().min(0),
  ...optionalItemFields,
});

const updateItemSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  price: z.int().min(0).optional(),
  ...optionalItemFields,
});

function serializeItem(item: ShopItem) {
  return {
    id: item.id,
    name: item.name,
    description: item.description,
    imageUrl: item.imageUrl,
    price: item.price,
    category: item.category,
    stock: item.stock,
    maxPerUser: item.maxPerUser,
    grantAmountCents: item.grantAmountCents,
    isActive: item.isActive,
    isPinned: item.isPinned,
    createdAt: iso(item.createdAt),
    updatedAt: iso(item.updatedAt),
  };
}

function toShopActor(actor: McpActor): ShopAdminActor {
  return { id: actor.userId, role: actor.role };
}

async function assertWriteAllowed(tokenId: string): Promise<void> {
  const result = await rateLimitIdentifier(tokenId, RATE_LIMITS.mcpWrite);
  if (!result.allowed) throw new Error("Write rate limit exceeded. Try again shortly.");
}

function rethrowExpected(err: unknown): never {
  if (err instanceof ShopAdminError) throw new Error(err.message);
  throw err;
}

export function registerWriteTools(server: McpServer, actor: McpActor): void {
  requireMcpScope(actor, "admin:write");
  const shopActor = toShopActor(actor);

  server.registerTool(
    "create_shop_item",
    {
      description: "Create a shop item in the credits shop.",
      inputSchema: createItemSchema,
    },
    async (args) => {
      await assertWriteAllowed(actor.tokenId);
      try {
        const item = await createShopItem(shopActor, {
          ...args,
          stock: args.stock ?? null,
          maxPerUser: args.maxPerUser ?? -1,
          isActive: args.isActive ?? true,
        });
        return toolResult({ item: serializeItem(item) });
      } catch (err) {
        rethrowExpected(err);
      }
    },
  );

  server.registerTool(
    "update_shop_item",
    {
      description: "Update fields on an existing shop item. Only the fields provided are changed.",
      inputSchema: updateItemSchema,
    },
    async ({ id, ...patch }) => {
      await assertWriteAllowed(actor.tokenId);
      if (Object.keys(patch).length === 0) {
        throw new Error("Provide at least one field to update.");
      }
      try {
        const item = await updateShopItem(shopActor, id, patch);
        return toolResult({ item: serializeItem(item) });
      } catch (err) {
        rethrowExpected(err);
      }
    },
  );

  server.registerTool(
    "set_shop_item_active",
    {
      description:
        "Show or hide a shop item. Does nothing when it already has the requested state.",
      inputSchema: z.object({ id: z.string(), isActive: z.boolean() }),
    },
    async ({ id, isActive }) => {
      await assertWriteAllowed(actor.tokenId);
      try {
        const current = await prisma.shopItem.findUnique({
          where: { id },
          select: { name: true, isActive: true },
        });
        if (!current) throw new Error("That item no longer exists.");
        if (current.isActive === isActive) {
          return toolResult({ changed: false, id, name: current.name, isActive: current.isActive });
        }
        const toggled = await setShopItemActive(shopActor, id);
        return toolResult({ changed: true, id, name: toggled.name, isActive: toggled.isActive });
      } catch (err) {
        rethrowExpected(err);
      }
    },
  );

  server.registerTool(
    "set_shop_item_pinned",
    {
      description:
        "Pin an item to the top of the shop or unpin it. Does nothing when it already has the requested state.",
      inputSchema: z.object({ id: z.string(), isPinned: z.boolean() }),
    },
    async ({ id, isPinned }) => {
      await assertWriteAllowed(actor.tokenId);
      try {
        const current = await prisma.shopItem.findUnique({
          where: { id },
          select: { name: true, isPinned: true },
        });
        if (!current) throw new Error("That item no longer exists.");
        if (current.isPinned === isPinned) {
          return toolResult({ changed: false, id, name: current.name, isPinned: current.isPinned });
        }
        const toggled = await setShopItemPinned(shopActor, id);
        return toolResult({ changed: true, id, name: toggled.name, isPinned: toggled.isPinned });
      } catch (err) {
        rethrowExpected(err);
      }
    },
  );

  server.registerTool(
    "delete_shop_item",
    {
      description: "Delete a shop item. Superadmin only, and refused while orders reference it.",
      inputSchema: z.object({ id: z.string() }),
    },
    async ({ id }) => {
      await assertWriteAllowed(actor.tokenId);
      try {
        const deleted = await deleteShopItem(shopActor, id);
        return toolResult({ deleted: true, id, name: deleted.name });
      } catch (err) {
        rethrowExpected(err);
      }
    },
  );

  server.registerTool(
    "refund_shop_order",
    {
      description:
        "Cancel a pending shop order and refund its credits. Superadmin only. Restores stock and " +
        "cancels a linked passport order that has not been delivered. Refused for orders that were " +
        "already fulfilled or cancelled; check an order with get_shop_order first.",
      inputSchema: z.object({
        orderId: z.string().min(1),
        reason: z.string().trim().min(1).max(500).optional(),
      }),
    },
    async ({ orderId, reason }) => {
      await assertWriteAllowed(actor.tokenId);
      if (!isSuperadminActor(actor)) {
        throw new Error("Only superadmins can cancel and refund orders.");
      }

      const result = await refundOrders([orderId], { actorId: actor.userId });
      const failure = result.failed[0];
      if (failure) throw new Error(failure.reason);

      const creditsRefunded = result.creditsRefunded[orderId] ?? 0;
      await auditLog({
        entityType: "ShopOrder",
        entityId: orderId,
        action: "SHOP_ORDER_CANCELLED",
        actor: actor.userId,
        actorType: "ADMIN",
        afterValue: { status: "CANCELLED", creditsRefunded, reason: reason ?? null, via: "mcp" },
        description: `Cancelled shop order and refunded ${creditsRefunded} credits`,
      });

      const order = await prisma.shopOrder.findUnique({
        where: { id: orderId },
        select: {
          userId: true,
          item: { select: { name: true } },
          quantity: true,
          cancelledAt: true,
          user: { select: { creditsBalance: true } },
        },
      });
      return toolResult({
        refunded: true,
        orderId,
        userId: order?.userId ?? null,
        itemName: order?.item.name ?? null,
        quantity: order?.quantity ?? null,
        creditsRefunded,
        balance: order?.user.creditsBalance ?? null,
        cancelledAt: iso(order?.cancelledAt),
      });
    },
  );
}
