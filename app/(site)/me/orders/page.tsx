import Link from "next/link";
import type { ShopOrderStatus } from "@/generated/prisma/enums";
import RewardCard from "@/app/components/RewardCard";
import { getCurrentUserWithRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import MeTabs from "../MeTabs";

export const dynamic = "force-dynamic";

const statusLabels: Record<ShopOrderStatus, string> = {
  PENDING: "placed",
  FULFILLED: "fulfilled",
  CANCELLED: "cancelled",
};

export default async function OrdersPage() {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const orders = await prisma.shopOrder.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      note: true,
      item: { select: { name: true } },
    },
  });

  return (
    <>
      <header className="mb-6">
        <h1 className="font-hc text-3xl leading-tight text-govuk-black sm:text-4xl">
          Orders
        </h1>
      </header>

      <MeTabs tone="cream" />

      {orders.length === 0 ? (
        <p className="text-[17px] text-[#85848f]">
          You haven&apos;t ordered anything yet.{" "}
          <Link
            href="/me/shop"
            className="font-bold text-govuk-blue underline underline-offset-2 hover:text-govuk-blue-hover"
          >
            Browse the shop
          </Link>
        </p>
      ) : (
        <ul role="list" className="flex flex-col gap-3">
          {orders.map((order) => (
            <li key={order.id}>
              <RewardCard
                title={order.item.name}
                note={order.note}
                status={statusLabels[order.status]}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
