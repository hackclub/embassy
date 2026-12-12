import { auditLog } from "@/lib/audit";
import { hasRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { ShopAdminError } from "./shop-admin.service";
import type { ShopAdminActor } from "./shop-admin.service";

export async function adjustShopItemStock(
  actor: ShopAdminActor,
  id: string,
  delta: number,
) {
  if (!hasRole(actor.role, "ADMIN")) {
    throw new ShopAdminError("forbidden", "You need admin access.");
  }
  const current = await prisma.shopItem.findUnique({
    where: { id },
    select: { name: true, stock: true },
  });
  if (!current)
    throw new ShopAdminError("not_found", "That item no longer exists.");
  if (current.stock === null || current.stock < 0) {
    throw new ShopAdminError(
      "conflict",
      `"${current.name}" has unlimited stock. Use update_shop_item to set a finite stock first.`,
    );
  }
  const nextStock = current.stock + delta;
  if (nextStock < 0) {
    throw new ShopAdminError(
      "conflict",
      `"${current.name}" only has ${current.stock} in stock.`,
    );
  }

  const won = await prisma.shopItem.updateMany({
    where: { id, stock: current.stock },
    data: { stock: nextStock },
  });
  if (won.count === 0) {
    throw new ShopAdminError(
      "conflict",
      `"${current.name}" was changed by someone else while you were looking. Check its stock and try again.`,
    );
  }

  await auditLog({
    entityType: "ShopItem",
    entityId: id,
    action: "SHOP_ITEM_STOCK_ADJUSTED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: { stock: current.stock },
    afterValue: { stock: nextStock },
    description: `Adjusted stock of shop item "${current.name}" by ${delta}`,
  });
  return {
    id,
    name: current.name,
    previousStock: current.stock,
    stock: nextStock,
  };
}
