import Image from "next/image";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { getBalance } from "@/lib/services/credits.service";
import { revealRecipientToken } from "@/lib/recipient-token";
import type { StatusVariant } from "@/app/components/status-variant";
import { mapOrderStateToVariant } from "@/app/components/status-variant";
import { StatusPill, MetaTag, type StatusTone } from "@/components/console/status-pill";
import MeTabs from "../MeTabs";
import BuyItemForm from "./BuyItemForm";

const ACTIVE_STATES = ["DELIVERED", "CANCELLED", "ERROR"];

/* These two tables replace a `.pix-tag` that picked pix-yellow / pix-magenta /
   pix-lilac by hand. On white those were 1.20:1, 3.43:1 and 1.61:1
   respectively, so the three states a buyer most needs to tell apart were the
   three hardest to read, and the "Unknown" fallback was cream on white at
   1.02:1 — inside a 20px chip that forced Inconsolata, uppercase and a 2px
   border, which is two design systems in one box. `StatusPill` is the console's
   own vocabulary and is built as fg-on-tinted-bg pairs that clear AA on their
   own grounds (7.0:1 to 9.5:1), so each state maps straight onto one tone. */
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

const ORDER_TONES: Record<StatusVariant, StatusTone> = {
  awaiting: "info",
  "in-progress": "info",
  ready: "info",
  pending: "info",
  delivered: "success",
  active: "success",
  cancelled: "danger",
  error: "danger",
  inactive: "danger",
  transit: "neutral",
  default: "neutral",
};

function OrderStatusPill({ variant }: { variant: StatusVariant }) {
  return (
    <StatusPill tone={ORDER_TONES[variant]}>{ORDER_LABELS[variant]}</StatusPill>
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
        {/* No glyph in front of the number. The black draughts king that used to
            sit there is a Unicode symbol, not an icon: it renders differently on
            every platform and a screen reader announces "black draughts king"
            before the credit amount. The sentence carries the meaning on its
            own, so the character is simply gone. */}
        <p className="text-lg font-bold text-govuk-green">
          {balance} credits
        </p>
      </div>

      {banner && (
        /* role="status", not "alert". This is server-rendered from ?hackatime=,
           so the live region is already in the accessibility tree by the time
           the browser looks for it and an alert never fires; status is the role
           that announces on insertion. */
        <div
          className={`govuk-notification-banner govuk-notification-banner--${banner.variant}`}
          role="status"
        >
          <p className="text-base font-bold text-govuk-black">{banner.title}</p>
          <p className="mt-1 text-sm text-govuk-black">{banner.text}</p>
        </div>
      )}

      {items.length === 0 ? (
        <div className="border-2 border-dashed border-govuk-border bg-white px-4 py-12 text-center">
          <p className="text-govuk-text-muted">There are no items in the shop yet.</p>
        </div>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => {
            const inStock = item.stock === null || item.stock < 0 || item.stock > 0;
            const soldOut = item.stock !== null && item.stock >= 0 && item.stock <= 0;
            const owned = ownedMap.get(item.id) ?? 0;
            return (
              <div
                key={item.id}
                className="flex flex-col border border-govuk-border bg-white p-5"
              >
                <div className="mb-3 aspect-4/3 overflow-hidden border border-govuk-border bg-govuk-grey-1">
                  {item.imageUrl ? (
                    /* No `imageRendering: "pixelated"`. That forced nearest-
                       neighbour upscaling on every product photo an admin
                       uploads, so real photographs came out blocky — a data-
                       legibility bug, not a style choice. */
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
                <h2 className="mb-1 text-lg font-bold text-govuk-black">
                  {item.name}
                </h2>
                {item.description && (
                  <p className="mb-2 text-sm leading-relaxed text-govuk-text">
                    {item.description}
                  </p>
                )}
                <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-bold text-govuk-black">
                    {item.price} credits
                  </span>
                  {soldOut ? (
                    <StatusPill tone="danger">Sold out</StatusPill>
                  ) : inStock ? (
                    <StatusPill tone="success">In stock</StatusPill>
                  ) : null}
                  {owned > 0 && <MetaTag>You own {owned}</MetaTag>}
                </div>
                <div className="mt-auto">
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
                </div>
              </div>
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
                className="flex flex-wrap items-center justify-between gap-3 border-b border-govuk-border py-4 first:border-t"
              >
                <span className="text-sm text-govuk-text-muted">
                  {new Intl.DateTimeFormat("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  }).format(order.createdAt)}
                </span>
                <OrderStatusPill variant={mapOrderStateToVariant(order.currentState)} />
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