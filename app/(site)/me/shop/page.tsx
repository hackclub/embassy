import Image from "next/image";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { getBalance } from "@/lib/services/credits.service";
import { revealRecipientToken } from "@/lib/recipient-token";
import type { StatusVariant } from "@/app/components/status-variant";
import { mapOrderStateToVariant } from "@/app/components/status-variant";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import MeTabs from "../MeTabs";
import BuyItemForm from "./BuyItemForm";

const ACTIVE_STATES = ["DELIVERED", "CANCELLED", "ERROR"];

const ORDER_LABELS: Record<StatusVariant, string> = {
  awaiting: "Awaiting details",
  "in-progress": "In progress",
  ready: "Ready",
  transit: "In transit",
  delivered: "Delivered",
  cancelled: "Cancelled",
  error: "Error",
  pending: "Pending",
  active: "Active",
  inactive: "Inactive",
  default: "Unknown",
};

const ORDER_BADGES: Record<StatusVariant, string> = {
  awaiting: "border-govuk-blue text-govuk-blue",
  "in-progress": "border-govuk-blue text-govuk-blue",
  ready: "border-govuk-blue text-govuk-blue",
  pending: "border-govuk-blue text-govuk-blue",
  delivered: "border-govuk-green bg-govuk-green text-govuk-white",
  active: "border-govuk-green bg-govuk-green text-govuk-white",
  cancelled: "border-govuk-red text-govuk-red",
  error: "border-govuk-red text-govuk-red",
  inactive: "border-govuk-red text-govuk-red",
  transit: "border-govuk-grey-4 text-govuk-grey-4",
  default: "border-govuk-grey-4 text-govuk-grey-4",
};

function OrderStatusBadge({ variant }: { variant: StatusVariant }) {
  return (
    <Badge variant="outline" className={ORDER_BADGES[variant]}>
      {ORDER_LABELS[variant]}
    </Badge>
  );
}

type BannerVariant = "success" | "warning" | "error";

const BANNER_MESSAGES: Record<string, { title: string; text: string; variant: BannerVariant }> = {
  linked: {
    title: "Hackatime linked",
    text: "Your Hackatime account is now connected. Your credits are ready to spend here.",
    variant: "success",
  },
  denied: {
    title: "Hackatime not linked",
    text: "You declined the Hackatime connection request. You can try again at any time.",
    variant: "warning",
  },
  unconfigured: {
    title: "Hackatime not linked",
    text: "Hackatime linking is not available right now. Try again later.",
    variant: "warning",
  },
  token_error: {
    title: "Hackatime link failed",
    text: "There was a problem getting an access token from Hackatime. Please try again.",
    variant: "error",
  },
  state_mismatch: {
    title: "Hackatime link failed",
    text: "The connection could not be verified. Please start again.",
    variant: "error",
  },
};

export const dynamic = "force-dynamic";

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<{ hackatime?: string }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const { hackatime } = await searchParams;
  const banner = hackatime ? BANNER_MESSAGES[hackatime] : undefined;

  const [items, balance, orderRows, ownedByItem] = await Promise.all([
    prisma.shopItem.findMany({
      where: { isActive: true },
      orderBy: { createdAt: "asc" },
    }),
    getBalance(user.id),
    prisma.passportOrder.findMany({
      where: { recipientUserId: user.id },
      orderBy: { createdAt: "desc" },
      select: { id: true, currentState: true, recipientToken: true, createdAt: true },
    }),
    prisma.shopOrder.groupBy({
      by: ["itemId"],
      where: { userId: user.id, status: { not: "CANCELLED" } },
      _sum: { quantity: true },
    }),
  ]);

  const orders = await Promise.all(
    orderRows.map(async (o) => ({
      ...o,
      trackHref: await revealRecipientToken(o.recipientToken),
    })),
  );

  const ownedMap = new Map(ownedByItem.map((r) => [r.itemId, r._sum.quantity ?? 0]));

  const hasActiveOrder = orders.some((o) => !ACTIVE_STATES.includes(o.currentState));

  return (
    <>
      <MeTabs tone="cream" />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold leading-tight text-govuk-black sm:text-4xl">
            Shop
          </h1>
          <p className="mt-2 text-sm text-govuk-text-muted">
            Spend your credits on real things.
          </p>
        </div>
        <p className="text-lg font-bold text-govuk-green">
          {balance} credits
        </p>
      </div>

      {banner && (
        <div
          className={`govuk-notification-banner govuk-notification-banner--${banner.variant}`}
          role="status"
        >
          <p className="text-base font-bold text-govuk-black">{banner.title}</p>
          <p className="mt-1 text-sm text-govuk-black">{banner.text}</p>
        </div>
      )}

      {items.length === 0 ? (
        <Card className="gap-0 py-12 text-center">
          <CardContent>
            <p className="text-govuk-text-muted">There are no items in the shop yet.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => {
            const inStock = item.stock === null || item.stock < 0 || item.stock > 0;
            const soldOut = item.stock !== null && item.stock >= 0 && item.stock <= 0;
            const owned = ownedMap.get(item.id) ?? 0;
            return (
              <Card key={item.id} className="gap-3 rounded-none py-0 ring-1 ring-govuk-grey-2">
                <div className="aspect-4/3 overflow-hidden border-b border-govuk-grey-2 bg-govuk-grey-1">
                  {item.imageUrl ? (
                    <Image
                      src={item.imageUrl}
                      alt={item.name}
                      width={400}
                      height={300}
                      style={{ width: "100%", height: "100%", objectFit: "cover" }}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center p-2 text-center text-sm text-govuk-text-muted">
                      {item.name}
                    </div>
                  )}
                </div>
                <CardContent className="flex flex-1 flex-col gap-2">
                  <h2 className="text-lg font-bold text-govuk-black">
                    {item.name}
                  </h2>
                  {item.description && (
                    <p className="text-sm leading-relaxed text-govuk-black">
                      {item.description}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-bold text-govuk-black">
                      {item.price} credits
                    </span>
                    {soldOut ? (
                      <Badge variant="outline" className="border-govuk-red text-govuk-red">
                        Sold out
                      </Badge>
                    ) : inStock ? (
                      <Badge
                        variant="outline"
                        className="border-govuk-green bg-govuk-green text-govuk-white"
                      >
                        In stock
                      </Badge>
                    ) : null}
                    {owned > 0 && (
                      <Badge variant="outline" className="border-govuk-grey-4 text-govuk-grey-4">
                        You own {owned}
                      </Badge>
                    )}
                  </div>
                </CardContent>
                <CardFooter className="rounded-none border-govuk-grey-2 bg-white">
                  <BuyItemForm
                    itemId={item.id}
                    itemName={item.name}
                    price={item.price}
                    balance={balance}
                    maxPerUser={item.maxPerUser}
                    owned={owned}
                    inStock={inStock}
                    requiresPassport={item.category === "passport"}
                    hasActiveOrder={item.category === "passport" && hasActiveOrder}
                  />
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}

      {orders.length > 0 && (
        <section className="mt-12">
          <h2 className="mb-4 text-2xl font-bold leading-tight text-govuk-black">
            Your passport orders
          </h2>
          <ul role="list">
            {orders.map((order) => (
              <li
                key={order.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-govuk-grey-2 py-4 first:border-t"
              >
                <span className="text-sm text-govuk-text-muted">
                  {new Intl.DateTimeFormat("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  }).format(order.createdAt)}
                </span>
                <OrderStatusBadge variant={mapOrderStateToVariant(order.currentState)} />
                {order.trackHref && (
                  <Link
                    href={`/track/${order.trackHref}`}
                    className="text-sm font-bold text-govuk-blue underline underline-offset-2 hover:text-govuk-blue-hover"
                  >
                    Track
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}