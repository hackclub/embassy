import { prisma } from "@/lib/prisma";
import { superadminEmailList } from "@/lib/superadmins";
import { orderValueCents } from "@/lib/budget";
import { lowStock, summarizeStamps } from "@/lib/stampStats";

const topItemCount = 6;

// env-listed superadmins keep PARTICIPANT in the db, so match their emails too
export function participantWhere() {
  const staffEmails = [...superadminEmailList()];
  return {
    role: "PARTICIPANT" as const,
    ...(staffEmails.length > 0 ? { NOT: { email: { in: staffEmails, mode: "insensitive" as const } } } : {}),
  };
}

export async function loadStampOverview(shippedHours: number, zineHours = 0) {
  const exclusions = await prisma.budgetOrderExclusion.findMany({ select: { shopOrderId: true } });
  const excludedIds = exclusions.map((row) => row.shopOrderId);
  const participant = participantWhere();
  const countedOrders = { id: { notIn: excludedIds }, user: participant };

  const [byType, spentOnShop, removedOrderFlow, earners, wallets, biggestWallet, ordersByStatus, itemTotals, items] =
    await Promise.all([
      prisma.creditTransaction.groupBy({
        by: ["type"],
        where: { user: participant },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      prisma.creditTransaction.aggregate({
        where: { type: "SPENT", shopOrderId: { not: null }, user: participant },
        _sum: { amount: true },
      }),
      prisma.creditTransaction.groupBy({
        by: ["type"],
        where: { shopOrderId: { in: excludedIds }, type: { in: ["SPENT", "REFUNDED"] }, user: participant },
        _sum: { amount: true },
      }),
      prisma.creditTransaction.groupBy({ by: ["userId"], where: { type: "EARNED", user: participant } }),
      prisma.user.aggregate({
        where: { ...participant, creditsBalance: { gt: 0 } },
        _sum: { creditsBalance: true },
        _count: { _all: true },
      }),
      prisma.user.aggregate({ where: participant, _max: { creditsBalance: true } }),
      prisma.shopOrder.groupBy({
        by: ["status"],
        where: countedOrders,
        _count: { _all: true },
        _sum: { creditsSpent: true, quantity: true },
      }),
      prisma.shopOrder.groupBy({
        by: ["itemId"],
        where: { ...countedOrders, status: { not: "CANCELLED" } },
        _count: { _all: true },
        _sum: { creditsSpent: true, quantity: true },
        orderBy: { _sum: { creditsSpent: "desc" } },
        take: topItemCount,
      }),
      prisma.shopItem.findMany({
        select: { id: true, name: true, price: true, stock: true, isActive: true, grantAmountCents: true, costCents: true },
      }),
    ]);

  const typeSum = (type: string) => byType.find((row) => row.type === type)?._sum.amount ?? 0;
  const spentTotal = -typeSum("SPENT");
  const shopSpent = -(spentOnShop._sum.amount ?? 0);
  const walletTotal = wallets._sum.creditsBalance ?? 0;

  const stamps = summarizeStamps({
    earned: typeSum("EARNED"),
    adjusted: typeSum("ADJUSTED"),
    refunded: typeSum("REFUNDED"),
    spentOnShop: shopSpent,
    spentElsewhere: spentTotal - shopSpent,
    spentOnRemovedOrders: -removedOrderFlow.reduce((sum, row) => sum + (row._sum.amount ?? 0), 0),
    walletTotal,
    shippedHours,
    zineHours,
  });

  const itemById = new Map(items.map((item) => [item.id, item]));
  const topItems = itemTotals.map((row) => {
    const item = itemById.get(row.itemId);
    const units = row._sum.quantity ?? 0;
    const stampsSpent = row._sum.creditsSpent ?? 0;
    return {
      id: row.itemId,
      name: item?.name ?? "Deleted item",
      orders: row._count._all,
      units,
      stampsSpent,
      valueCents: orderValueCents({
        creditsSpent: stampsSpent,
        quantity: units,
        grantAmountCents: item?.grantAmountCents ?? null,
        itemCostCents: item?.costCents ?? null,
      }),
    };
  });

  const stockAlerts = items
    .filter((item) => item.isActive)
    .map((item) => ({ id: item.id, name: item.name, stock: item.stock, level: lowStock(item.stock) }))
    .filter((item) => item.level !== null)
    .sort((left, right) => (left.stock ?? 0) - (right.stock ?? 0));

  const status = (name: "PENDING" | "FULFILLED" | "CANCELLED") => {
    const row = ordersByStatus.find((entry) => entry.status === name);
    return { orders: row?._count._all ?? 0, stamps: row?._sum.creditsSpent ?? 0 };
  };

  return {
    stamps,
    people: {
      earners: earners.length,
      holders: wallets._count._all,
      biggestWallet: Math.max(0, biggestWallet._max.creditsBalance ?? 0),
      averageWallet: wallets._count._all > 0 ? walletTotal / wallets._count._all : 0,
      transactions: byType.reduce((sum, row) => sum + row._count._all, 0),
    },
    shop: {
      pending: status("PENDING"),
      fulfilled: status("FULFILLED"),
      cancelled: status("CANCELLED"),
      activeItems: items.filter((item) => item.isActive).length,
      topItems,
      stockAlerts,
    },
  };
}

export type StampOverview = Awaited<ReturnType<typeof loadStampOverview>>;
