"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { ShopError } from "@/lib/services/shop.service";
import { auditLog } from "@/lib/audit";
import logger from "@/lib/logger";

export type ShopAdminFormState = { error?: string; ok?: string } | undefined;

async function requireAdmin(): Promise<{ id: string } | null> {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin/shop");
  if (!hasRole(actor.role, "ADMIN")) return null;
  return actor;
}

async function requireSuperadmin(): Promise<{ id: string } | null> {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin/shop");
  if (!hasRole(actor.role, "SUPERADMIN")) return null;
  return actor;
}

const itemSchema = z.object({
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
  imageUrl: z
    .string()
    .trim()
    .url("Enter a valid image URL")
    .optional()
    .nullable()
    .or(z.literal("")),
  price: z.preprocess(
    (v) =>
      v === null || (typeof v === "string" && v.trim() === "")
        ? undefined
        : v,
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
    (v) => (v === "" || v === null ? null : v),
    z.coerce
      .number({ error: "Enter a stock count" })
      .int("Stock must be a whole number")
      .min(-1, "Stock must be -1 (infinite) or 0+")
      .nullable(),
  ),
  maxPerUser: z.preprocess(
    (v) => (v === "" || v === null ? -1 : v),
    z.coerce
      .number({ error: "Enter a limit for each maker" })
      .int("Max per user must be a whole number")
      .min(-1, "Max per user must be -1 (unlimited) or 0+"),
  ),
  isActive: z.coerce.boolean(),
});

function optional(v: FormDataEntryValue | null): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length > 0 ? t : null;
}

function describeIssues(issues: readonly { message: string }[]): string {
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

export async function upsertShopItemAction(
  _prev: ShopAdminFormState,
  formData: FormData,
): Promise<ShopAdminFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };

  const itemId = optional(formData.get("itemId"));
  const parsed = itemSchema.safeParse({
    name: formData.get("name"),
    description: optional(formData.get("description")),
    imageUrl: formData.get("imageUrl") || undefined,
    price: formData.get("price"),
    category: optional(formData.get("category")),
    stock: formData.get("stock") ?? null,
    maxPerUser: formData.get("maxPerUser"),
    isActive: formData.get("isActive") === "on",
  });
  if (!parsed.success) {
    return { error: describeIssues(parsed.error.issues) };
  }

  const data = {
    name: parsed.data.name,
    description: parsed.data.description,
    imageUrl: parsed.data.imageUrl || null,
    price: parsed.data.price,
    category: parsed.data.category,
    stock: parsed.data.stock,
    maxPerUser: parsed.data.maxPerUser,
    isActive: parsed.data.isActive,
  };

  try {
    if (itemId) {
      await prisma.shopItem.update({ where: { id: itemId }, data });
    } else {
      await prisma.shopItem.create({ data });
    }
  } catch (err) {
    if (err instanceof ShopError) return { error: err.message };
    return { error: "Couldn't save the item. Try again." };
  }

  await auditLog({
    entityType: "ShopItem",
    entityId: itemId ?? "new",
    action: itemId ? "SHOP_ITEM_UPDATED" : "SHOP_ITEM_CREATED",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: data,
    description: `${itemId ? "Updated" : "Created"} shop item "${data.name}" (${data.price} credits)`,
  });

  revalidatePath("/admin/shop");
  return { ok: itemId ? "Item updated." : "Item created." };
}

export async function toggleShopItemActiveAction(
  _prev: ShopAdminFormState,
  formData: FormData,
): Promise<ShopAdminFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };

  const itemId = optional(formData.get("itemId"));
  if (!itemId) return { error: "Couldn't work out which item to toggle." };

  const item = await prisma.shopItem.findUnique({
    where: { id: itemId },
    select: { isActive: true, name: true },
  });
  if (!item) return { error: "That item no longer exists." };

  const nextIsActive = !item.isActive;
  const won = await prisma.shopItem.updateMany({
    where: { id: itemId, isActive: item.isActive },
    data: { isActive: nextIsActive },
  });
  if (won.count === 0) {
    return {
      error: `"${item.name}" was changed by someone else while you were looking. Check whether it should be visible before trying again.`,
    };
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

  revalidatePath("/admin/shop");
  revalidatePath("/me/shop");
  return {
    ok: `"${item.name}" is now ${nextIsActive ? "visible in" : "hidden from"} the shop.`,
  };
}

function ordersBlockDeleteMessage(name: string, orderCount: number): string {
  return `"${name}" has ${orderCount} order${orderCount === 1 ? "" : "s"}, so it can't be deleted. Hide it instead, or cancel the orders first.`;
}

function isForeignKeyViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const code = (err as { code?: unknown }).code;
  return code === "P2003" || code === "23503";
}

export async function deleteShopItemAction(
  _prev: ShopAdminFormState,
  formData: FormData,
): Promise<ShopAdminFormState> {
  const actor = await requireSuperadmin();
  if (!actor) return { error: "You need superadmin access to delete an item." };

  const itemId = optional(formData.get("itemId"));
  if (!itemId) return { error: "Couldn't work out which item to delete." };

  const existing = await prisma.shopItem.findUnique({
    where: { id: itemId },
    select: { name: true },
  });
  if (!existing) return { error: "That item no longer exists." };

  const refuse = async (orderCount: number) => {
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
    return { error: ordersBlockDeleteMessage(existing.name, orderCount) };
  };

  const orderCount = await prisma.shopOrder.count({ where: { itemId } });
  if (orderCount > 0) return refuse(orderCount);

  try {
    await prisma.shopItem.delete({ where: { id: itemId } });
  } catch (err) {
    if (isForeignKeyViolation(err)) {
      const raced = await prisma.shopOrder.count({ where: { itemId } });
      return refuse(raced);
    }
    logger.error(
      { err: err instanceof Error ? err.message : String(err), itemId },
      "shop_item_delete_failed",
    );
    return { error: "Couldn't delete the item. Try again." };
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

  revalidatePath("/admin/shop");
  revalidatePath("/me/shop");
  return { ok: `Deleted "${existing.name}".` };
}

