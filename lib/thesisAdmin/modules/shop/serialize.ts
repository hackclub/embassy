import type { Prisma } from "@/generated/prisma/client";
import { shopRegions } from "@/lib/shop-regions";
import { stampAmount } from "../../currency";

export const itemInclude = {
  regionPrices: true,
} satisfies Prisma.ShopItemInclude;

export type ItemRow = Prisma.ShopItemGetPayload<{
  include: typeof itemInclude;
}>;

function regionOrder(region: string): number {
  const index = (shopRegions as readonly string[]).indexOf(region);
  return index === -1 ? shopRegions.length : index;
}

export function serializeItem(item: ItemRow) {
  const regions = [...item.regionPrices]
    .sort((left, right) => regionOrder(left.region) - regionOrder(right.region))
    .map((row) => ({
      region: row.region,
      available: !row.hidden,
      price: row.price === null ? null : stampAmount(row.price),
      cost_cents: row.costCents,
    }));
  return {
    id: item.id,
    slug: null,
    name: item.name,
    description: item.description ?? "",
    image_url: item.imageUrl,
    category: item.category,
    price: stampAmount(item.price),
    value_cents: null,
    cost_cents: item.costCents,
    regions,
    // a negative stock is the old way of saying unlimited
    stock: item.stock === null || item.stock < 0 ? null : item.stock,
    max_per_order: item.maxPerUser,
    person_limit: null,
    physical: true,
    active: item.isActive,
    pinned: item.isPinned,
    sort: 0,
    extra: {
      grant_cents: item.grantAmountCents,
      sourcing_url: item.sourcingUrl,
      sourcing_notes: item.sourcingNotes ?? "",
      separate_queue: item.separateQueue,
    },
    created_at: item.createdAt.toISOString(),
    updated_at: item.updatedAt.toISOString(),
  };
}
