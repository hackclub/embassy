import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { getBalance } from "@/lib/services/credits.service";
import { revealRecipientToken } from "@/lib/recipient-token";
import { decryptPIIFields } from "@/lib/encryption";
import { itemNeedsShipping } from "@/lib/phone-number";
import type { StatusVariant } from "@/app/components/status-variant";
import { mapOrderStateToVariant } from "@/app/components/status-variant";
import { Badge } from "@/components/ui/badge";
import ShopItemCard, { type ShopItem } from "./ShopItemCard";
import ShopGrid from "./ShopGrid";
import { isSelfHostedImageUrl } from "@/lib/r2-public-url";
import { hackatimeLinkBanner } from "@/lib/hackatime-link-messages";
import type { MakerAddress } from "./BuyItemForm";
import { stamps } from "./stamps";
import { resolveItemPrice } from "@/lib/shop-pricing";
import { regionForCountry, shopRegionLabels } from "@/lib/shop-regions";
import HcaDetailsPrompt, { hcaNoAddressText } from "../HcaDetailsPrompt";
import { hcaAddressPortalUrl, wasHcaFetched } from "@/lib/hca-scopes";
import { getBaseUrl } from "@/lib/base-url";
import { slickPanelClass, slickPillClass } from "../cardFinish";
import MeNav from "../MeNav";
import MeHeader from "../MeHeader";
import MeNotice from "../MeNotice";
import Eyebrow from "../Eyebrow";
import ShopCategoryNav from "./ShopCategoryNav";
import { buildShopCategories } from "./shopCategories";
import ShopTermsGate, { ShopTermsList } from "./ShopTermsGate";
import { hasAcceptedShopTerms } from "@/lib/shop-terms";

type AddressRow = {
  addressLine1: string | null;
  addressLine2: string | null;
  addressCity: string | null;
  addressState: string | null;
  addressPostal: string | null;
  addressCountry: string | null;
  phoneNumber?: string | null;
};

const ADDRESS_FIELDS = [
  "addressLine1",
  "addressLine2",
  "addressCity",
  "addressState",
  "addressPostal",
  "addressCountry",
] as const satisfies readonly (keyof AddressRow)[];

async function makerAddress(
  row: AddressRow | null,
): Promise<MakerAddress | null> {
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

export const dynamic = "force-dynamic";

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<{ hackatime?: string; category?: string; hca?: string }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const { hackatime, category, hca } = await searchParams;
  const banner = hackatimeLinkBanner(hackatime);

  const [items, balance, orderRows, ownedByItem, addressRow] =
    await Promise.all([
      prisma.shopItem.findMany({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          description: true,
          imageUrl: true,
          price: true,
          category: true,
          stock: true,
          maxPerUser: true,
          grantAmountCents: true,
          isPinned: true,
          regionPrices: { select: { region: true, price: true, hidden: true } },
        },
        orderBy: [{ isPinned: "desc" }, { createdAt: "asc" }],
      }),
      getBalance(user.id),
      prisma.passportOrder.findMany({
        where: { recipientUserId: user.id },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          currentState: true,
          recipientToken: true,
          createdAt: true,
        },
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
          phoneNumber: true,
          shopTermsVersion: true,
        },
      }),
    ]);

  const termsAccepted = hasAcceptedShopTerms(addressRow?.shopTermsVersion);
  const [address, phoneNumber, countryOpen, orders] = await Promise.all([
    makerAddress(addressRow),
    addressRow?.phoneNumber
      ? decryptPIIFields(addressRow, ["phoneNumber"] as const).then(
          (open) => open.phoneNumber,
        )
      : null,
    addressRow?.addressCountry
      ? decryptPIIFields(addressRow, ["addressCountry"] as const)
      : null,
    Promise.all(
      orderRows.map(async (o) => ({
        ...o,
        trackHref: await revealRecipientToken(o.recipientToken),
      })),
    ),
  ]);

  const makerRegion = countryOpen
    ? regionForCountry(countryOpen.addressCountry)
    : null;
  const shopItems = items.flatMap((item) => {
    const resolution = resolveItemPrice(item.price, item.regionPrices, makerRegion);
    if (resolution.status === "hidden") return [];
    return [{ item, price: resolution.status === "priced" ? resolution.price : null }];
  });

  const ownedMap = new Map(
    ownedByItem.map((row) => [row.itemId, row._sum.quantity ?? 0]),
  );

  const categories = buildShopCategories(
    shopItems.map(({ item }) => item.category),
  );
  const activeSlug = categories.some((entry) => entry.slug === category)
    ? (category ?? null)
    : null;
  const visibleItems = activeSlug
    ? shopItems.filter(({ item }) => item.category === activeSlug)
    : shopItems;

  const shopPath = activeSlug
    ? `/me/shop?category=${encodeURIComponent(activeSlug)}`
    : "/me/shop";

  const addAddressHref =
    wasHcaFetched(hca) && !address
      ? hcaAddressPortalUrl(`${getBaseUrl()}${shopPath}`)
      : null;

  const hasActiveOrder = orders.some(
    (order) => !ACTIVE_STATES.includes(order.currentState),
  );

  return (
    <>
      <MeHeader title="Shop" subtitle="spend your stamps on real things">
        <p className="flex items-baseline gap-2">
          <span className="font-pixel-hackers text-4xl leading-none tabular-nums text-govuk-black">
            {balance}
          </span>
          <span className="font-inconsolata text-xs uppercase tracking-[0.08em] text-govuk-text-muted">
            {stamps(balance)}
          </span>
        </p>
      </MeHeader>

      <MeNav />

      {banner && (
        <MeNotice
          title={banner.title}
          text={banner.text}
          alert={banner.variant === "error"}
        />
      )}

      {!termsAccepted ? null : makerRegion === null ? (
        <HcaDetailsPrompt redirectTo={shopPath} addAddressHref={addAddressHref}>
          {addAddressHref
            ? hcaNoAddressText
            : "Prices depend on where you live. Fetch your address from Hack Club Auth to see what each item costs."}
        </HcaDetailsPrompt>
      ) : (
        <p className="mb-4">
          <span className={slickPillClass}>
            prices for {shopRegionLabels[makerRegion]}
          </span>
        </p>
      )}

      {!termsAccepted && <ShopTermsGate />}

      {shopItems.length === 0 ? (
        <section className={`${slickPanelClass} max-w-md p-4`}>
          <h2 className="text-lg font-medium leading-tight">
            Shelves are empty
          </h2>
          <p className="mt-2 text-sm">
            nothing in the shop yet, check back soon
          </p>
        </section>
      ) : (
        <div className="relative grid grid-cols-1 gap-6">
          <ShopCategoryNav categories={categories} activeSlug={activeSlug} />
          {visibleItems.length === 0 ? (
            <p className="text-sm text-govuk-text-muted">
              nothing in this category yet
            </p>
          ) : (
            <ShopGrid key={activeSlug ?? "all"}>
              {visibleItems.map(({ item, price }) => {
                const card: ShopItem = {
                  id: item.id,
                  name: item.name,
                  description: item.description,
                  imageUrl: item.imageUrl,
                  price,
                  stock: item.stock,
                  maxPerUser: item.maxPerUser,
                  isPinned: item.isPinned,
                  owned: ownedMap.get(item.id) ?? 0,
                  inStock:
                    item.stock === null || item.stock < 0 || item.stock > 0,
                  requiresPassport: item.category === "passport",
                  needsShipping: itemNeedsShipping(item),
                  hasActiveOrder:
                    item.category === "passport" && hasActiveOrder,
                };
                return (
                  <ShopItemCard
                    key={item.id}
                    item={card}
                    balance={balance}
                    address={address}
                    phoneNumber={phoneNumber}
                    addAddressHref={addAddressHref}
                    selfHosted={isSelfHostedImageUrl(item.imageUrl)}
                  />
                );
              })}
            </ShopGrid>
          )}
        </div>
      )}

      {orders.length > 0 && (
        <section className="mt-12">
          <Eyebrow>your passport orders</Eyebrow>
          <ul role="list" className="grid gap-6 lg:grid-cols-2">
            {orders.map((order) => (
              <li
                key={order.id}
                className={`${slickPanelClass} flex flex-wrap items-center justify-between gap-3 p-4`}
              >
                <span className="font-inconsolata text-sm tabular-nums">
                  {new Intl.DateTimeFormat("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  }).format(order.createdAt)}
                </span>
                <OrderStatusBadge
                  variant={mapOrderStateToVariant(order.currentState)}
                />
                {order.trackHref && (
                  <Link
                    href={`/track/${order.trackHref}`}
                    className="inline-flex min-h-11 items-center px-1 font-inconsolata text-sm font-bold underline underline-offset-4"
                  >
                    Track
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {termsAccepted && (
        <details className={`${slickPanelClass} mt-12 max-w-xl p-4`}>
          <summary className="cursor-pointer text-sm font-medium">
            shop terms you agreed to
          </summary>
          <div className="mt-3">
            <ShopTermsList />
          </div>
        </details>
      )}
    </>
  );
}
