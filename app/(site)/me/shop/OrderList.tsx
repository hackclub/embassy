import Image from "next/image";
import Link from "next/link";
import { mapOrderStateToVariant, type StatusVariant } from "@/components/console/status-variant";
import type { ShopOrderStatus } from "@/generated/prisma/enums";
import { formatCents } from "@/lib/budget";
import { prisma } from "@/lib/prisma";
import { isSelfHostedImageUrl } from "@/lib/r2-public-url";
import { revealRecipientToken } from "@/lib/recipient-token";
import { slickFocusClass, tagPlainClass, tagSolidClass } from "../cardFinish";

const passportStatus: Record<StatusVariant, [string, boolean]> = {
  awaiting: ["Awaiting details", false],
  "in-progress": ["In progress", false],
  ready: ["Ready", false],
  transit: ["In transit", false],
  delivered: ["Delivered", true],
  cancelled: ["Cancelled", false],
  error: ["Error", false],
  pending: ["Pending", false],
  active: ["Active", true],
  inactive: ["Inactive", false],
  default: ["Unknown", false],
};

const shopStatus: Record<ShopOrderStatus, [string, boolean]> = {
  PENDING: ["Placed", false],
  FULFILLED: ["Sent", true],
  CANCELLED: ["Cancelled", false],
};

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

function grantNote(order: {
  status: ShopOrderStatus;
  fulfillmentMethod: string | null;
  fallbackGrantCents: number | null;
}): string | null {
  if (order.fulfillmentMethod !== "GRANT" || order.fallbackGrantCents === null) return null;
  const amount = formatCents(order.fallbackGrantCents);
  return order.status === "FULFILLED"
    ? `We couldn't source this, so we sent you a ${amount} HCB grant to buy it yourself.`
    : `We couldn't source this, so we're sending you a ${amount} HCB grant to buy it yourself.`;
}

async function loadOrders(userId: string) {
  const [shopOrders, passportOrders] = await Promise.all([
    prisma.shopOrder.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        quantity: true,
        fulfillmentMethod: true,
        fallbackGrantCents: true,
        createdAt: true,
        item: { select: { name: true, imageUrl: true } },
      },
    }),
    prisma.passportOrder.findMany({
      where: { recipientUserId: userId },
      select: {
        id: true,
        shopOrderId: true,
        currentState: true,
        recipientToken: true,
        createdAt: true,
      },
    }),
  ]);

  const passports = await Promise.all(
    passportOrders.map(async (order) => ({
      ...order,
      status: passportStatus[mapOrderStateToVariant(order.currentState)],
      trackToken: await revealRecipientToken(order.recipientToken),
    })),
  );
  const passportByShopOrder = new Map(passports.map((order) => [order.shopOrderId, order]));
  const shopOrderIds = new Set(shopOrders.map((order) => order.id));

  return [
    ...shopOrders.map((order) => {
      const passport = passportByShopOrder.get(order.id);
      return {
        id: order.id,
        name: order.item.name,
        imageUrl: order.item.imageUrl,
        quantity: order.quantity,
        createdAt: order.createdAt,
        status: passport?.status ?? shopStatus[order.status],
        trackToken: passport?.trackToken ?? null,
        note: grantNote(order),
      };
    }),
    ...passports
      .filter((order) => !order.shopOrderId || !shopOrderIds.has(order.shopOrderId))
      .map((order) => ({
        id: order.id,
        name: "Passport",
        imageUrl: "/embassy-passport.png",
        quantity: 1,
        createdAt: order.createdAt,
        status: order.status,
        trackToken: order.trackToken,
        note: null,
      })),
  ].sort((first, second) => second.createdAt.getTime() - first.createdAt.getTime());
}

export default async function OrderList({ userId }: { userId: string }) {
  const orders = await loadOrders(userId);
  if (orders.length === 0) {
    return (
      <p className="py-8 text-center text-govuk-text-muted dark:text-white/65">
        Nothing here yet. Things you buy will show up here.
      </p>
    );
  }
  return (
    <ul role="list" className="divide-y divide-black/10 dark:divide-white/10">
      {orders.map(({ status: [label, finished], ...order }) => (
        <li key={order.id} className="flex items-center gap-4 py-3">
          <span className="relative size-14 shrink-0 overflow-hidden rounded-lg bg-black/[0.04] dark:bg-white/[0.06]">
            {order.imageUrl && (
              <Image
                src={order.imageUrl}
                alt=""
                fill
                sizes="56px"
                unoptimized={isSelfHostedImageUrl(order.imageUrl)}
                className="object-contain p-1"
              />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block break-words text-base leading-tight font-medium">
              {order.name}
              {order.quantity > 1 && ` × ${order.quantity}`}
            </span>
            <span className="mt-0.5 block text-sm text-govuk-text-muted dark:text-white/65">
              {dateFormat.format(order.createdAt)}
              {order.trackToken && (
                <>
                  {" · "}
                  <Link
                    href={`/track/${order.trackToken}`}
                    className={`rounded font-medium text-govuk-black underline underline-offset-4 dark:text-white ${slickFocusClass}`}
                  >
                    Track
                  </Link>
                </>
              )}
            </span>
            {order.note && <span className="mt-1 block text-sm">{order.note}</span>}
          </span>
          <span
            className={`shrink-0 rounded px-2 py-0.5 text-xs font-medium ${
              finished ? tagSolidClass : tagPlainClass
            }`}
          >
            {label}
          </span>
        </li>
      ))}
    </ul>
  );
}
