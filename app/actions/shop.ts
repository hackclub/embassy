"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import {
  createShopItem,
  deleteShopItem,
  setShopItemActive,
  setShopItemPinned,
  ShopAdminError,
  updateShopItem,
} from "@/lib/services/shop-admin.service";
import { parseCostDollars } from "@/lib/shop-cost";
import { regionalPricesFromForm } from "@/lib/shop-region-input";
import type { ShopAdminActor } from "@/lib/services/shop-admin.service";

export type ShopAdminFormState = { error?: string; ok?: string } | undefined;

async function requireAdmin(): Promise<ShopAdminActor | null> {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin/shop");
  if (!hasRole(actor.role, "ADMIN")) return null;
  return actor;
}

async function requireSuperadmin(): Promise<ShopAdminActor | null> {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin/shop");
  if (!hasRole(actor.role, "SUPERADMIN")) return null;
  return actor;
}

function optional(value: FormDataEntryValue | null): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function field(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof ShopAdminError ? err.message : fallback;
}

export async function upsertShopItemAction(
  _prev: ShopAdminFormState,
  formData: FormData,
): Promise<ShopAdminFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };

  const itemId = optional(formData.get("itemId"));
  const cost = parseCostDollars(field(formData.get("costDollars")));
  if (cost === "invalid") return { error: "Enter the internal cost as dollars, like 4.50." };
  const input = {
    name: field(formData.get("name")),
    description: optional(formData.get("description")),
    imageUrl: optional(formData.get("imageUrl")) ?? undefined,
    price: field(formData.get("price")),
    category: optional(formData.get("category")),
    stock: field(formData.get("stock")),
    maxPerUser: field(formData.get("maxPerUser")),
    grantAmountDollars: optional(formData.get("grantAmountDollars")),
    costCents: cost,
    sourcingUrl: optional(formData.get("sourcingUrl")),
    sourcingNotes: optional(formData.get("sourcingNotes")),
    separateQueue: formData.get("separateQueue") === "on",
    isActive: formData.get("isActive") === "on",
    isPinned: formData.get("isPinned") === "on",
    regionalPrices: regionalPricesFromForm(formData),
  };

  try {
    if (itemId) {
      await updateShopItem(actor, itemId, input);
    } else {
      await createShopItem(actor, input);
    }
  } catch (err) {
    return { error: errorMessage(err, "Couldn't save the item. Try again.") };
  }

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

  try {
    const result = await setShopItemActive(actor, itemId);
    revalidatePath("/admin/shop");
    revalidatePath("/me/shop");
    return {
      ok: `"${result.name}" is now ${result.isActive ? "visible in" : "hidden from"} the shop.`,
    };
  } catch (err) {
    return {
      error: errorMessage(err, "Couldn't change visibility. Try again."),
    };
  }
}

export async function toggleShopItemPinnedAction(
  _prev: ShopAdminFormState,
  formData: FormData,
): Promise<ShopAdminFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: "You need admin access." };

  const itemId = optional(formData.get("itemId"));
  if (!itemId) return { error: "Couldn't work out which item to pin." };

  try {
    const result = await setShopItemPinned(actor, itemId);
    revalidatePath("/admin/shop");
    revalidatePath("/me/shop");
    return {
      ok: `"${result.name}" is now ${result.isPinned ? "pinned to the top of" : "unpinned from"} the shop.`,
    };
  } catch (err) {
    return { error: errorMessage(err, "Couldn't change the pin. Try again.") };
  }
}

export async function deleteShopItemAction(
  _prev: ShopAdminFormState,
  formData: FormData,
): Promise<ShopAdminFormState> {
  const actor = await requireSuperadmin();
  if (!actor) return { error: "You need superadmin access to delete an item." };

  const itemId = optional(formData.get("itemId"));
  if (!itemId) return { error: "Couldn't work out which item to delete." };

  try {
    const result = await deleteShopItem(actor, itemId);
    revalidatePath("/admin/shop");
    revalidatePath("/me/shop");
    return { ok: `Deleted "${result.name}".` };
  } catch (err) {
    return { error: errorMessage(err, "Couldn't delete the item. Try again.") };
  }
}
