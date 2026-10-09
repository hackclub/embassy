import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { getBalance } from "@/lib/services/credits.service";
import { revealRecipientToken } from "@/lib/recipient-token";
import { decryptPIIFields } from "@/lib/encryption";
import type { StatusVariant } from "@/app/components/status-variant";
import { mapOrderStateToVariant } from "@/app/components/status-variant";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import MeTabs from "../MeTabs";
import ShopItemCard, { type ShopItem } from "./ShopItemCard";
import { isSelfHostedImageUrl } from "@/lib/r2-public-url";
import type { MakerAddress } from "./BuyItemForm";
import { stamps } from "./stamps";

type AddressRow = {
  addressLine1: string | null;
  addressLine2: string | null;
  addressCity: string | null;
  addressState: string | null;
  addressPostal: string | null;
  addressCountry: string | null;
};

const ADDRESS_FIELDS = [
  "addressLine1",
  "addressLine2",
  "addressCity",
  "addressState",
  "addressPostal",
  "addressCountry",
] as const satisfies readonly (keyof AddressRow)[];

async function makerAddress(row: AddressRow | null): Promise<MakerAddress | null> {
  if (!row?.addressLine1) return null;
  const open = await decryptPIIFields<AddressRow>(row, ADDRESS_FIELDS);
  return {
    line1: open.addressLine1,
    line2: open.addressLine2,
    city: open.addressCity,
    state: open.addressState,
    postal: open.addressPostal,
    country: open.addressCountry,
  };
}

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
    text: "Your Hackatime account is now connected. Your stamps are ready to spend here.",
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

  const [items, balance, orderRows, ownedByItem, addressRow] = await Promise.all([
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
    prisma.user.findUnique({
      where: { id: user.id },
      select: {
        addressLine1: true,
        addressLine2: true,
        addressCity: true,
        addressState: true,
        addressPostal: true,
        addressCountry: true,
      },
    }),
  ]);

  const address = await makerAddress(addressRow);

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
          <h1 className="font-hc text-3xl leading-tight text-govuk-black sm:text-4xl">
            Shop
          </h1>
          <p className="mt-2 text-sm text-govuk-text-muted">
            Spend your stamps on real things.
          </p>
        </div>
        <p className="text-lg font-bold text-govuk-green">
          {balance} {stamps(balance)}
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
        <Card variant="square" className="py-12 text-center">
          <CardContent>
            <p className="text-govuk-text-muted">There are no items in the shop yet.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-3 lg:gap-x-12">
          {items.map((item) => {
            const card: ShopItem = {
              id: item.id,
              name: item.name,
              description: item.description,
              imageUrl: item.imageUrl,
              price: item.price,
              stock: item.stock,
              maxPerUser: item.maxPerUser,
              owned: ownedMap.get(item.id) ?? 0,
              inStock: item.stock === null || item.stock < 0 || item.stock > 0,
              requiresPassport: item.category === "passport",
              hasActiveOrder: item.category === "passport" && hasActiveOrder,
            };
            return (
              <ShopItemCard
                key={item.id}
                item={card}
                balance={balance}
                address={address}
                selfHosted={isSelfHostedImageUrl(item.imageUrl)}
              />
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