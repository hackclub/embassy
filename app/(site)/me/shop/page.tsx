import Image from "next/image";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { getBalance } from "@/lib/services/credits.service";
import { revealRecipientToken } from "@/lib/recipient-token";
import type { StatusVariant } from "@/app/components/status-variant";
import { mapOrderStateToVariant } from "@/app/components/status-variant";
import MeTabs from "../MeTabs";
import BuyItemForm from "./BuyItemForm";

const ACTIVE_STATES = ["DELIVERED", "CANCELLED", "ERROR"];

function PixStatusBadge({ variant }: { variant: StatusVariant }) {
  const cls = ["delivered", "active"].includes(variant)
    ? "border-pix-yellow text-pix-yellow"
    : ["cancelled", "error", "inactive"].includes(variant)
      ? "border-pix-magenta text-pix-magenta"
      : ["in-progress", "ready", "pending", "awaiting"].includes(variant)
        ? "border-pix-lilac text-pix-lilac"
        : "border-pix-ink/40 text-pix-ink/50";
  const labels: Record<StatusVariant, string> = {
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
  return (
    <span className={`pix-tag whitespace-nowrap text-xs ${cls}`}>
      {labels[variant]}
    </span>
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
          <h1 className="font-pixel-hackers text-3xl leading-tight text-black sm:text-4xl">
            Shop
          </h1>
          <p className="mt-2 text-sm text-black/60">
            Spend your credits on real things.
          </p>
        </div>
        <p className="flex items-center gap-2 font-inconsolata text-lg font-bold uppercase text-[#00703c]">
          <Image
            src="/embassy-passes.png"
            alt=""
            aria-hidden="true"
            width={44}
            height={44}
            className="h-8 w-auto"
          />
          {balance} credits
        </p>
      </div>

      {banner && (
        <div
          className={`mb-6 border-2 bg-white/60 px-4 py-3 ${
            banner.variant === "success"
              ? "border-pix-yellow"
              : banner.variant === "warning"
                ? "border-pix-lilac"
                : "border-pix-magenta"
          }`}
          role="alert"
        >
          <p className="font-inconsolata text-sm font-bold uppercase tracking-wide text-black">
            {banner.title}
          </p>
          <p className="text-sm text-black/80">{banner.text}</p>
        </div>
      )}

      {items.length === 0 ? null : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => {
            const inStock = item.stock === null || item.stock < 0 || item.stock > 0;
            const soldOut = item.stock !== null && item.stock >= 0 && item.stock <= 0;
            const owned = ownedMap.get(item.id) ?? 0;
            return (
              <div key={item.id} className="pix-card flex flex-col p-5">
                <div className="mb-3 aspect-4/3 overflow-hidden border-2 border-pix-ink/15 bg-pix-ink/5">
                  {item.imageUrl ? (
                    <Image
                      src={item.imageUrl}
                      alt={item.name}
                      width={400}
                      height={300}
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        imageRendering: "pixelated",
                      }}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center font-inconsolata text-sm font-bold text-pix-ink/40">
                      {item.name}
                    </div>
                  )}
                </div>
                <h2 className="font-inconsolata mb-1 text-lg font-bold text-pix-ink">
                  {item.name}
                </h2>
                {item.description && (
                  <p className="mb-2 text-sm leading-relaxed text-pix-ink/55">
                    {item.description}
                  </p>
                )}
                <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-inconsolata font-bold text-pix-yellow">
                    {item.price} credits
                  </span>
                  {soldOut ? (
                    <span className="pix-tag border-pix-magenta text-pix-magenta">Sold out</span>
                  ) : inStock ? (
                    <span className="pix-tag border-pix-blue text-pix-blue">In stock</span>
                  ) : null}
                  {owned > 0 && (
                    <span className="pix-tag border-pix-ink/40 text-pix-ink/50">
                      You own {owned}
                    </span>
                  )}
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
          <h2 className="mb-4 font-pixel-hackers text-2xl leading-tight text-black sm:text-3xl">
            Your passport orders
          </h2>
          <ul role="list">
            {orders.map((order) => (
              <li
                key={order.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-black/15 py-4 first:border-t"
              >
                <span className="font-inconsolata text-sm text-black/50">
                  {new Intl.DateTimeFormat("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  }).format(order.createdAt)}
                </span>
                <PixStatusBadge variant={mapOrderStateToVariant(order.currentState)} />
                {order.trackHref && (
                  <Link
                    href={`/track/${order.trackHref}`}
                    className="pix-link font-inconsolata text-sm font-bold uppercase"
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