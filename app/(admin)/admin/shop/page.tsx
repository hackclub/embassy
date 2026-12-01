import { prisma } from "@/lib/prisma";
import { hasRole } from "@/lib/org";
import { requireAdminPage } from "@/lib/guards";
import ShopAdminClient from "./ShopAdminClient";

export default async function AdminShopPage() {
  const user = await requireAdminPage();

  const [items, pendingOrders] = await Promise.all([
    prisma.shopItem.findMany({ include: { regionPrices: true }, orderBy: [{ isPinned: "desc" }, { createdAt: "asc" }] }),
    prisma.shopOrder.count({ where: { status: "PENDING" } }),
  ]);

  return (
    <ShopAdminClient
      isSuperadmin={hasRole(user.role, "SUPERADMIN")}
      pendingOrders={pendingOrders}
      items={items.map(({ regionPrices, ...i }) => ({
        ...i,
        regionalPrices: regionPrices.map(({ region, price, hidden, costCents }) => ({ region, price, hidden, costCents })),
        createdAt: i.createdAt.toISOString(),
        updatedAt: i.updatedAt.toISOString(),
      }))}
    />
  );
}
