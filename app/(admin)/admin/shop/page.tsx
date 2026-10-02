import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import ShopAdminClient from "./ShopAdminClient";

export default async function AdminShopPage() {
  const user = await getCurrentUserWithRole();
  if (!user || !hasRole(user.role, "ADMIN")) redirect("/admin");

  const [items, pendingOrders] = await Promise.all([
    prisma.shopItem.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.shopOrder.count({ where: { status: "PENDING" } }),
  ]);

  return (
    <ShopAdminClient
      isSuperadmin={hasRole(user.role, "SUPERADMIN")}
      pendingOrders={pendingOrders}
      items={items.map((i) => ({
        ...i,
        createdAt: i.createdAt.toISOString(),
        updatedAt: i.updatedAt.toISOString(),
      }))}
    />
  );
}
