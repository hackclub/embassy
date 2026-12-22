import { prisma } from "@/lib/prisma";
import { getLockedItemIds } from "@/lib/services/communityGoal.service";
import { getBalance } from "@/lib/services/credits.service";
import { decryptPIIFields } from "@/lib/encryption";
import { itemNeedsShipping } from "@/lib/phone-number";
import { isSelfHostedImageUrl } from "@/lib/r2-public-url";
import { resolveItemPrice } from "@/lib/shop-pricing";
import { regionForCountry } from "@/lib/shop-regions";
import { hcaAddressPortalUrl, wasHcaFetched } from "@/lib/hca-scopes";
import { getBaseUrl } from "@/lib/base-url";
import { hasAcceptedShopTerms } from "@/lib/shop-terms";
import { itemSlugs } from "./itemSlugs";
import type { MakerAddress } from "./HcaAddress";
import type { ShopEntry } from "./ShopBrowser";

type AddressRow = {
  addressLine1: string | null;
  addressLine2: string | null;
  addressCity: string | null;
  addressState: string | null;
  addressPostal: string | null;
  addressCountry: string | null;
  phoneNumber?: string | null;
};

const addressFields = [
  "addressLine1",
  "addressLine2",
  "addressCity",
  "addressState",
  "addressPostal",
  "addressCountry",
] as const satisfies readonly (keyof AddressRow)[];

const finishedPassportStates = ["DELIVERED", "CANCELLED", "ERROR"];

async function makerAddress(
  row: AddressRow | null,
): Promise<MakerAddress | null> {
  if (!row?.addressLine1) return null;
  const open = await decryptPIIFields<AddressRow>(row, addressFields);
  return {
    line1: open.addressLine1,
    line2: open.addressLine2,
    city: open.addressCity,
    state: open.addressState,
    postal: open.addressPostal,
    country: open.addressCountry,
  };
}

export function addAddressHrefFor({
  hca,
  address,
  returnPath,
}: {
  hca: string | undefined;
  address: MakerAddress | null;
  returnPath: string;
}): string | null {
  return wasHcaFetched(hca) && !address
    ? hcaAddressPortalUrl(`${getBaseUrl()}${returnPath}`)
    : null;
}

// userId must be the signed-in maker: this returns their address and phone
export async function loadShopViewer(userId: string) {
  const [items, balance, passportRows, ownedByItem, addressRow, lockedItemIds] =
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
          createdAt: true,
          regionPrices: { select: { region: true, price: true, hidden: true } },
        },
        orderBy: [{ isPinned: "desc" }, { createdAt: "asc" }],
      }),
      getBalance(userId),
      prisma.passportOrder.findMany({
        where: { recipientUserId: userId },
        select: { currentState: true },
      }),
      prisma.shopOrder.groupBy({
        by: ["itemId"],
        where: { userId, status: { not: "CANCELLED" } },
        _sum: { quantity: true },
      }),
      prisma.user.findUnique({
        where: { id: userId },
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
      getLockedItemIds(),
    ]);

  const [address, phoneNumber, countryOpen] = await Promise.all([
    makerAddress(addressRow),
    addressRow?.phoneNumber
      ? decryptPIIFields(addressRow, ["phoneNumber"] as const).then(
          (open) => open.phoneNumber,
        )
      : null,
    addressRow?.addressCountry
      ? decryptPIIFields(addressRow, ["addressCountry"] as const)
      : null,
  ]);

  const makerRegion = countryOpen
    ? regionForCountry(countryOpen.addressCountry)
    : null;
  const ownedMap = new Map(
    ownedByItem.map((row) => [row.itemId, row._sum.quantity ?? 0]),
  );
  const hasActiveOrder = passportRows.some(
    (order) => !finishedPassportStates.includes(order.currentState),
  );

  const slugs = itemSlugs(items);
  const entries = items.flatMap((item): ShopEntry[] => {
    const resolution = resolveItemPrice(item.price, item.regionPrices, makerRegion);
    if (resolution.status === "hidden") return [];
    return [
      {
        id: item.id,
        slug: slugs.get(item.id) ?? item.id,
        name: item.name,
        description: item.description,
        imageUrl: item.imageUrl,
        price: resolution.status === "priced" ? resolution.price : null,
        stock: item.stock,
        maxPerUser: item.maxPerUser,
        isPinned: item.isPinned,
        owned: ownedMap.get(item.id) ?? 0,
        inStock: item.stock === null || item.stock < 0 || item.stock > 0,
        locked: lockedItemIds.has(item.id),
        requiresPassport: item.category === "passport",
        needsShipping: itemNeedsShipping(item),
        hasActiveOrder: item.category === "passport" && hasActiveOrder,
        category: item.category,
        selfHosted: isSelfHostedImageUrl(item.imageUrl),
        addedAt: item.createdAt.getTime(),
      },
    ];
  });

  return {
    entries,
    balance,
    address,
    phoneNumber,
    makerRegion,
    termsAccepted: hasAcceptedShopTerms(addressRow?.shopTermsVersion),
  };
}
