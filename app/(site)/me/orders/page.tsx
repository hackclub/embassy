import Link from "next/link";
import type { ShopOrderStatus } from "@/generated/prisma/enums";
import RewardCard from "@/app/components/RewardCard";
import { getCurrentUserWithRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { formatCents } from "@/lib/budget";
import MeNav from "../MeNav";
import MeHeader from "../MeHeader";
import Eyebrow from "../Eyebrow";
import { MetalFinish, cardClass, ordersMetal } from "../cardFinish";

export const dynamic = "force-dynamic";

function grantNote(order: {
  status: ShopOrderStatus;
  fulfillmentMethod: string | null;
  fallbackGrantCents: number | null;
  note: string | null;
}): string | null {
  if (order.fulfillmentMethod !== "GRANT" || order.fallbackGrantCents === null) return order.note;
  const amount = formatCents(order.fallbackGrantCents);
  const grantText =
    order.status === "FULFILLED"
      ? `we couldn't source this, so we sent you a ${amount} HCB grant to buy it yourself`
      : `we couldn't source this, so we're sending you a ${amount} HCB grant to buy it yourself`;
  return order.note ? `${order.note} · ${grantText}` : grantText;
}

function statusLabel(order: { status: ShopOrderStatus; fulfillmentMethod: string | null }): string {
  if (order.fulfillmentMethod === "GRANT" && order.status === "FULFILLED") return "sent";
  return statusLabels[order.status];
}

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
      fulfillmentMethod: true,
      fallbackGrantCents: true,
      item: { select: { name: true } },
    },
  });

  return (
    <>
      <MeHeader title="Orders" subtitle="everything you've bought" />

      <MeNav />

      {orders.length === 0 ? (
        <Link href="/me/shop" className={`${cardClass} max-w-md`}>
          <MetalFinish layers={ordersMetal} />
          <h2 className="font-pixel-hackers text-xl leading-tight">
            Nothing here yet
          </h2>
          <p className="mt-2 text-sm">
            you haven&apos;t ordered anything. go spend some stamps in the shop
          </p>
        </Link>
      ) : (
        <>
          <Eyebrow>
            {orders.length} {orders.length === 1 ? "order" : "orders"}
          </Eyebrow>
          <ul role="list" className="grid gap-6 lg:grid-cols-2">
            {orders.map((order) => (
              <li key={order.id}>
                <RewardCard
                  title={order.item.name}
                  note={grantNote(order)}
                  status={statusLabel(order)}
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
