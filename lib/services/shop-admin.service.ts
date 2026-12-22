import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { auditLog } from "@/lib/audit";
import { hasRole } from "@/lib/org";
import logger from "@/lib/logger";
import { isHttpsUrl, maxCostCents } from "@/lib/shop-cost";
import { regionalPricesSchema } from "@/lib/shop-region-input";
import type { Role } from "@/generated/prisma/client";

export type ShopAdminActor = { id: string; role: Role };

export class ShopAdminError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const imageUrl = z
  .string()
  .trim()
  .url("Enter a valid image URL")
  .optional()
  .nullable()
  .or(z.literal(""));

export const shopItemFields = {
  name: z
    .string({ error: "Enter a name" })
    .trim()
    .min(2, "Name is too short")
    .max(80, "Name is too long"),
  description: z
    .string()
    .trim()
    .max(300, "Description is too long")
    .optional()
    .nullable(),
  imageUrl,
  price: z.preprocess(
    (value) =>
      value === null || (typeof value === "string" && value.trim() === "") ? undefined : value,
    z.coerce
      .number({ error: "Enter a price" })
      .int("Price must be a whole number")
      .min(0, "Price can't be negative"),
  ),
  category: z
    .string()
    .trim()
    .max(40, "Category is too long")
    .optional()
    .nullable(),
  stock: z.preprocess(
    (value) => (value === "" || value === null || value === undefined ? null : value),
    z.coerce
      .number({ error: "Enter a stock count" })
      .int("Stock must be a whole number")
      .min(-1, "Stock must be -1 (infinite) or 0+")
      .nullable(),
  ),
  maxPerUser: z.preprocess(
    (value) => (value === "" || value === null || value === undefined ? -1 : value),
    z.coerce
      .number({ error: "Enter a limit for each maker" })
      .int("Max per user must be a whole number")
      .min(-1, "Max per user must be -1 (unlimited) or 0+"),
  ),
  grantAmountDollars: z.preprocess(
    (value) => (value === "" || value === null || value === undefined ? null : value),
    z.coerce
      .number({ error: "Enter a grant amount" })
      .int("Grant amount must be a whole number of dollars")
      .positive("Grant amount must be positive")
      .max(1_000_000, "Grant amount is unreasonably large")
      .nullable()
      .optional(),
  ),
  costCents: z
    .int("Cost must be a whole number of cents")
    .min(0, "Cost can't be negative")
    .max(maxCostCents, "Cost is unreasonably large")
    .nullable()
    .optional(),
  sourcingUrl: z
    .string()
    .trim()
    .max(2000, "Sourcing link is too long")
    .refine((value) => value === "" || isHttpsUrl(value), "Sourcing link must start with https://")
    .nullable()
    .optional(),
  sourcingNotes: z
    .string()
    .trim()
    .max(1000, "Sourcing notes are too long")
    .nullable()
    .optional(),
  separateQueue: z.boolean().optional(),
  isActive: z.coerce.boolean().optional(),
  isPinned: z.coerce.boolean().optional(),
  regionalPrices: regionalPricesSchema.optional(),
};

function toGrantAmountCents(dollars: number | null): number | null {
  return dollars === null ? null : Math.round(dollars * 100);
}

export const shopItemCreateSchema = z.object(shopItemFields);
export const shopItemUpdateSchema = z.object(shopItemFields).partial();

export type ShopItemCreateInput = z.input<typeof shopItemCreateSchema>;
export type ShopItemUpdateInput = z.input<typeof shopItemUpdateSchema>;

export function describeIssues(issues: readonly { message: string }[]): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const issue of issues) {
    const text = issue.message.trim();
    if (text.length === 0 || seen.has(text)) continue;
    seen.add(text);
    parts.push(/[.!?]$/.test(text) ? text : `${text}.`);
  }
  const [first] = parts;
  if (first === undefined) return "Invalid item details.";
  if (parts.length === 1) return first;
  return parts.join(" ");
}

function assertAdmin(actor: ShopAdminActor): void {
  if (!hasRole(actor.role, "ADMIN")) {
    throw new ShopAdminError("forbidden", "You need admin access.");
  }
}

function assertSuperadmin(actor: ShopAdminActor): void {
  if (!hasRole(actor.role, "SUPERADMIN")) {
    throw new ShopAdminError(
      "forbidden",
      "You need superadmin access to delete an item.",
    );
  }
}

function itemData(input: z.output<typeof shopItemCreateSchema>) {
  return {
    name: input.name,
    description: input.description ?? null,
    imageUrl: input.imageUrl || null,
    price: input.price,
    category: input.category ?? null,
    stock: input.stock ?? null,
    maxPerUser: input.maxPerUser ?? -1,
    grantAmountCents: toGrantAmountCents(input.grantAmountDollars ?? null),
    costCents: input.costCents ?? null,
    sourcingUrl: input.sourcingUrl || null,
    sourcingNotes: input.sourcingNotes || null,
    separateQueue: input.separateQueue ?? false,
    isActive: input.isActive ?? true,
    isPinned: input.isPinned ?? false,
  };
}

export async function createShopItem(
  actor: ShopAdminActor,
  input: ShopItemCreateInput,
) {
  assertAdmin(actor);
  const parsed = shopItemCreateSchema.safeParse(input);
  if (!parsed.success)
    throw new ShopAdminError("invalid", describeIssues(parsed.error.issues));

  const data = itemData(parsed.data);
  const regionalPrices = parsed.data.regionalPrices ?? [];
  const item = await prisma.shopItem.create({
    data: {
      ...data,
      ...(regionalPrices.length > 0 ? { regionPrices: { create: regionalPrices } } : {}),
    },
    include: { regionPrices: true },
  });

  await auditLog({
    entityType: "ShopItem",
    entityId: item.id,
    action: "SHOP_ITEM_CREATED",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: { ...data, regionalPrices },
    description: `Created shop item "${data.name}" (${data.price} credits)`,
  });

  return item;
}

export async function updateShopItem(
  actor: ShopAdminActor,
  itemId: string,
  input: ShopItemUpdateInput,
) {
  assertAdmin(actor);
  const parsed = shopItemUpdateSchema.safeParse(input);
  if (!parsed.success)
    throw new ShopAdminError("invalid", describeIssues(parsed.error.issues));

  const existing = await prisma.shopItem.findUnique({
    where: { id: itemId },
    include: { regionPrices: true },
  });
  if (!existing)
    throw new ShopAdminError("not_found", "That item no longer exists.");

  const patch = parsed.data;
  const data = {
    ...(patch.name === undefined ? {} : { name: patch.name }),
    ...(patch.description === undefined
      ? {}
      : { description: patch.description }),
    ...(patch.imageUrl === undefined
      ? {}
      : { imageUrl: patch.imageUrl || null }),
    ...(patch.price === undefined ? {} : { price: patch.price }),
    ...(patch.category === undefined ? {} : { category: patch.category }),
    ...(patch.stock === undefined ? {} : { stock: patch.stock }),
    ...(patch.maxPerUser === undefined ? {} : { maxPerUser: patch.maxPerUser }),
    ...(patch.grantAmountDollars === undefined
      ? {}
      : { grantAmountCents: toGrantAmountCents(patch.grantAmountDollars) }),
    ...(patch.costCents === undefined ? {} : { costCents: patch.costCents }),
    ...(patch.sourcingUrl === undefined ? {} : { sourcingUrl: patch.sourcingUrl || null }),
    ...(patch.sourcingNotes === undefined ? {} : { sourcingNotes: patch.sourcingNotes || null }),
    ...(patch.separateQueue === undefined ? {} : { separateQueue: patch.separateQueue }),
    ...(patch.isActive === undefined ? {} : { isActive: patch.isActive }),
    ...(patch.isPinned === undefined ? {} : { isPinned: patch.isPinned }),
  };

  // a row that doesn't mention its cost keeps the cost it had
  const regionalPrices = patch.regionalPrices?.map((row) => ({
    ...row,
    costCents:
      row.costCents === undefined
        ? (existing.regionPrices.find((current) => current.region === row.region)?.costCents ?? null)
        : row.costCents,
  }));

  const item = await prisma.shopItem.update({
    where: { id: itemId },
    data: {
      ...data,
      ...(regionalPrices === undefined
        ? {}
        : { regionPrices: { deleteMany: {}, create: regionalPrices } }),
    },
    include: { regionPrices: true },
  });

  await auditLog({
    entityType: "ShopItem",
    entityId: itemId,
    action: "SHOP_ITEM_UPDATED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: existing,
    afterValue: {
      ...existing,
      ...data,
      ...(regionalPrices === undefined ? {} : { regionPrices: regionalPrices }),
    },
    description: `Updated shop item "${data.name ?? existing.name}" (${data.price ?? existing.price} credits)`,
  });

  return item;
}

export async function setShopItemActive(actor: ShopAdminActor, itemId: string) {
  assertAdmin(actor);
  const item = await prisma.shopItem.findUnique({
    where: { id: itemId },
    select: { isActive: true, name: true },
  });
  if (!item)
    throw new ShopAdminError("not_found", "That item no longer exists.");

  const nextIsActive = !item.isActive;
  const won = await prisma.shopItem.updateMany({
    where: { id: itemId, isActive: item.isActive },
    data: { isActive: nextIsActive },
  });
  if (won.count === 0) {
    throw new ShopAdminError(
      "conflict",
      `"${item.name}" was changed by someone else while you were looking. Check whether it should be visible before trying again.`,
    );
  }

  await auditLog({
    entityType: "ShopItem",
    entityId: itemId,
    action: "SHOP_ITEM_VISIBILITY_CHANGED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: { isActive: item.isActive },
    afterValue: { isActive: nextIsActive },
    description: `${item.isActive ? "Hid" : "Showed"} shop item`,
  });

  return { name: item.name, isActive: nextIsActive };
}

export async function setShopItemPinned(actor: ShopAdminActor, itemId: string) {
  assertAdmin(actor);
  const item = await prisma.shopItem.findUnique({
    where: { id: itemId },
    select: { isPinned: true, name: true },
  });
  if (!item)
    throw new ShopAdminError("not_found", "That item no longer exists.");

  const nextIsPinned = !item.isPinned;
  const won = await prisma.shopItem.updateMany({
    where: { id: itemId, isPinned: item.isPinned },
    data: { isPinned: nextIsPinned },
  });
  if (won.count === 0) {
    throw new ShopAdminError(
      "conflict",
      `"${item.name}" was changed by someone else while you were looking. Check whether it should be pinned before trying again.`,
    );
  }

  await auditLog({
    entityType: "ShopItem",
    entityId: itemId,
    action: "SHOP_ITEM_PIN_CHANGED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: { isPinned: item.isPinned },
    afterValue: { isPinned: nextIsPinned },
    description: `${item.isPinned ? "Unpinned" : "Pinned"} shop item`,
  });

  return { name: item.name, isPinned: nextIsPinned };
}

function ordersBlockDeleteMessage(name: string, orderCount: number): string {
  return `"${name}" has ${orderCount} order${orderCount === 1 ? "" : "s"}, so it can't be deleted. Hide it instead, or cancel the orders first.`;
}

function isForeignKeyViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const code = (err as { code?: unknown }).code;
  return code === "P2003" || code === "23503";
}

export async function deleteShopItem(actor: ShopAdminActor, itemId: string) {
  assertSuperadmin(actor);

  const existing = await prisma.shopItem.findUnique({
    where: { id: itemId },
    select: { name: true },
  });
  if (!existing)
    throw new ShopAdminError("not_found", "That item no longer exists.");

  const refuse = async (orderCount: number): Promise<never> => {
    await auditLog({
      entityType: "ShopItem",
      entityId: itemId,
      action: "SHOP_ITEM_DELETE_REFUSED",
      actor: actor.id,
      actorType: "ADMIN",
      beforeValue: existing,
      afterValue: { orderCount },
      description: `Refused to delete shop item "${existing.name}", ${orderCount} order${orderCount === 1 ? "" : "s"} still reference it`,
    });
    throw new ShopAdminError(
      "has_orders",
      ordersBlockDeleteMessage(existing.name, orderCount),
    );
  };

  // a gift with no order yet still holds the item
  const countOrders = async () =>
    (await prisma.shopOrder.count({ where: { itemId } })) +
    (await prisma.shopGift.count({ where: { itemId, shopOrderId: null } }));
  const orderCount = await countOrders();
  if (orderCount > 0) await refuse(orderCount);

  try {
    await prisma.shopItem.delete({ where: { id: itemId } });
  } catch (err) {
    if (isForeignKeyViolation(err)) {
      await refuse(await countOrders());
    }
    logger.error(
      { err: err instanceof Error ? err.message : String(err), itemId },
      "shop_item_delete_failed",
    );
    throw new ShopAdminError(
      "delete_failed",
      "Couldn't delete the item. Try again.",
    );
  }

  await auditLog({
    entityType: "ShopItem",
    entityId: itemId,
    action: "SHOP_ITEM_DELETED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: existing,
    description: `Deleted shop item "${existing.name}"`,
  });

  return { name: existing.name };
}
