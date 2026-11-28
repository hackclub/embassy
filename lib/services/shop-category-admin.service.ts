import { auditLog } from "@/lib/audit";
import { hasRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { ShopAdminError } from "./shop-admin.service";
import type { ShopAdminActor } from "./shop-admin.service";

export const maxCategoryLength = 40;

export type ShopCategorySummary = {
  category: string | null;
  itemCount: number;
  activeCount: number;
};

export type CategoryRenameResult = {
  changed: boolean;
  dryRun: boolean;
  from: string;
  to: string | null;
  items: { id: string; name: string; before: string | null }[];
};

export async function listShopCategories(): Promise<ShopCategorySummary[]> {
  const items = await prisma.shopItem.findMany({
    select: { category: true, isActive: true },
  });
  const summaries = new Map<string | null, ShopCategorySummary>();
  for (const item of items) {
    const category = item.category?.trim() || null;
    const summary = summaries.get(category) ?? { category, itemCount: 0, activeCount: 0 };
    summary.itemCount += 1;
    if (item.isActive) summary.activeCount += 1;
    summaries.set(category, summary);
  }
  // uncategorised items sort last
  return [...summaries.values()].sort((left, right) => {
    if (left.category === null) return 1;
    if (right.category === null) return -1;
    return left.category.localeCompare(right.category);
  });
}

export async function renameShopCategory(
  actor: ShopAdminActor,
  from: string,
  to: string | null,
  dryRun: boolean,
): Promise<CategoryRenameResult> {
  if (!hasRole(actor.role, "ADMIN")) {
    throw new ShopAdminError("forbidden", "You need admin access.");
  }
  const source = from.trim();
  const target = to?.trim() || null;
  if (!source) throw new ShopAdminError("invalid", "Give the category to rename.");
  if (target && target.length > maxCategoryLength) {
    throw new ShopAdminError("invalid", "Category is too long");
  }

  // case-insensitive so "Stickers" and "stickers" merge into one
  const matched = await prisma.shopItem.findMany({
    where: { category: { equals: source, mode: "insensitive" } },
    select: { id: true, name: true, category: true },
    orderBy: { name: "asc" },
  });
  const items = matched
    .filter((item) => item.category !== target)
    .map((item) => ({ id: item.id, name: item.name, before: item.category }));
  const result = { changed: items.length > 0, dryRun, from: source, to: target, items };
  if (dryRun || items.length === 0) return result;

  await prisma.shopItem.updateMany({
    where: { id: { in: items.map((item) => item.id) } },
    data: { category: target },
  });
  await auditLog({
    entityType: "ShopItem",
    entityId: items.map((item) => item.id).join(","),
    action: "SHOP_ITEM_UPDATED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: { items },
    afterValue: { category: target },
    description: `Renamed shop category "${source}" to ${target ? `"${target}"` : "none"} on ${items.length} items`,
  });
  return result;
}
