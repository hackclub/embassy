import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  createShopItem,
  deleteShopItem,
  updateShopItem,
} from "@/lib/services/shop-admin.service";
import { forbidden, invalid, notFound } from "../../errors";
import { isEmbassyOnlyCategory, isEmbassyOnlyItem } from "../orders/serialize";
import type { AdminContext } from "../../module";
import { defineRoute } from "../../module";
import { buildPage, pageFields, pageWindow } from "../../pagination";
import { serviceActor, staffActor } from "../../staffActor";
import { viaServices } from "../../serviceErrors";
import { created, ok } from "../../types";
import { fields, optional } from "../../validation";
import {
  createItemShape,
  toServiceInput,
  updateItemShape,
  type ItemBody,
} from "./fields";
import { itemInclude, serializeItem } from "./serialize";

export async function loadItem(id: string) {
  const item = await prisma.shopItem.findUnique({
    where: { id },
    include: itemInclude,
  });
  if (!item) throw notFound("That item no longer exists.");
  return item;
}

const embassyOnlyRefusal =
  "Passport and Hack Club ID items are managed in Embassy only.";

// keeps the line the orders module draws: nothing here may move an item into or out of it
async function guardEmbassyOnly(
  input: { category?: string | null; separateQueue?: boolean },
  itemId?: string,
) {
  if (input.separateQueue !== undefined) throw forbidden(embassyOnlyRefusal);
  if (isEmbassyOnlyCategory(input.category))
    throw forbidden(embassyOnlyRefusal);
  if (itemId && input.category !== undefined) {
    const item = await prisma.shopItem.findUnique({
      where: { id: itemId },
      select: { separateQueue: true, category: true },
    });
    if (item && isEmbassyOnlyItem(item)) throw forbidden(embassyOnlyRefusal);
  }
}

export async function auditItem(
  context: AdminContext,
  action: string,
  itemId: string,
  after: Record<string, unknown> = {},
) {
  await context.audit({
    entityType: "ShopItem",
    entityId: itemId,
    action,
    after,
  });
}

const listQuery = {
  ...pageFields,
  q: optional(fields.string({ max: 100 })),
  category: optional(fields.string({ max: 40 })),
  active: optional(fields.boolean()),
};

export const itemRoutes = [
  defineRoute({
    method: "GET",
    pattern: "/shop/items",
    action: "list",
    query: listQuery,
    handler: async ({ query }) => {
      const window = pageWindow(query);
      const where: Prisma.ShopItemWhereInput = {
        ...(query.q
          ? { name: { contains: query.q, mode: "insensitive" } }
          : {}),
        ...(query.category
          ? { category: { equals: query.category, mode: "insensitive" } }
          : {}),
        ...(query.active === undefined ? {} : { isActive: query.active }),
      };
      const [rows, total] = await Promise.all([
        prisma.shopItem.findMany({
          where,
          include: itemInclude,
          orderBy: [{ isPinned: "desc" }, { name: "asc" }, { id: "asc" }],
          skip: window.offset,
          take: window.limit + 1,
        }),
        prisma.shopItem.count({ where }),
      ]);
      return ok(buildPage(rows.map(serializeItem), window, total));
    },
  }),
  defineRoute({
    method: "GET",
    pattern: "/shop/items/:id",
    action: "get",
    handler: async ({ params }) => {
      const id = params.id as string;
      const item = await loadItem(id);
      const pending = await prisma.shopOrder.aggregate({
        where: { itemId: id, status: "PENDING" },
        _count: { _all: true },
        _sum: { quantity: true },
      });
      return ok({
        item: serializeItem(item),
        orders: {
          pending: pending._count._all,
          units: pending._sum.quantity ?? 0,
        },
      });
    },
  }),
  defineRoute<object, ItemBody>({
    method: "POST",
    pattern: "/shop/items",
    action: "create",
    body: createItemShape,
    handler: async (context) => {
      const input = toServiceInput(context.body);
      await guardEmbassyOnly(input);
      const actor = await staffActor(context);
      const item = await viaServices(() =>
        createShopItem(serviceActor(actor), input),
      );
      await auditItem(context, "THESIS_SHOP_ITEM_CREATED", item.id);
      return created({ item: serializeItem(item) });
    },
  }),
  defineRoute<object, ItemBody>({
    method: "PATCH",
    pattern: "/shop/items/:id",
    action: "update",
    body: updateItemShape,
    handler: async (context) => {
      const id = context.params.id as string;
      const input = toServiceInput(context.body);
      if (Object.keys(input).length === 0)
        throw invalid("Send at least one field to change.", "body");
      await guardEmbassyOnly(input, id);
      const actor = await staffActor(context);
      const item = await viaServices(() =>
        updateShopItem(serviceActor(actor), id, input),
      );
      await auditItem(context, "THESIS_SHOP_ITEM_UPDATED", id, {
        fields: Object.keys(input),
      });
      return ok({ item: serializeItem(item) });
    },
  }),
  defineRoute({
    method: "DELETE",
    pattern: "/shop/items/:id",
    action: "delete",
    minRole: "superadmin",
    handler: async (context) => {
      const id = context.params.id as string;
      const item = serializeItem(await loadItem(id));
      const actor = await staffActor(context);
      await viaServices(() => deleteShopItem(serviceActor(actor), id));
      await auditItem(context, "THESIS_SHOP_ITEM_DELETED", id);
      return ok({ item });
    },
  }),
];
