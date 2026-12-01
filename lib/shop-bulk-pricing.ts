import { z } from "zod";
import { dropBlankRegionRows } from "./shop-region-input";
import { shopRegions } from "./shop-regions";
import type { ShopRegion } from "./shop-regions";

export const priceChangeSchema = z
  .object({
    price: z.int().min(0, "Price can't be negative").optional(),
    percent: z.number().min(-100, "A price can't drop by more than 100%").max(1000).optional(),
  })
  .refine((change) => (change.price === undefined) !== (change.percent === undefined), {
    message: "Give either price or percent, not both",
  });

export type PriceChange = z.infer<typeof priceChangeSchema>;

export const bulkItemUpdateSchema = z
  .object({
    id: z.string().min(1),
    base: priceChangeSchema.optional(),
    regions: z.partialRecord(z.enum(shopRegions), priceChangeSchema).optional(),
  })
  .refine((update) => update.base !== undefined || Object.keys(update.regions ?? {}).length > 0, {
    message: "Each update needs a base or regions change",
  });

export const bulkPriceInputSchema = z.object({
  updates: z.array(bulkItemUpdateSchema).min(1).max(100),
  dryRun: z.boolean().default(false),
});

export type BulkItemUpdate = z.infer<typeof bulkItemUpdateSchema>;

export interface PricedRow {
  region: ShopRegion;
  price: number | null;
  hidden: boolean;
  costCents?: number | null;
}

export interface PricedItem {
  id: string;
  name: string;
  price: number;
  regionPrices: PricedRow[];
}

export interface PriceSnapshot {
  price: number;
  regionalPrices: PricedRow[];
}

export interface BulkPricePlan {
  id: string;
  name: string;
  changed: boolean;
  before: PriceSnapshot;
  after: PriceSnapshot;
}

export function applyPriceChange(current: number, change: PriceChange): number {
  if (change.price !== undefined) return change.price;
  return Math.max(0, Math.round(current * (1 + (change.percent ?? 0) / 100)));
}

function sortRows(rows: PricedRow[]): PricedRow[] {
  return [...rows].sort((left, right) => shopRegions.indexOf(left.region) - shopRegions.indexOf(right.region));
}

export function planItemPriceChange(item: PricedItem, update: BulkItemUpdate): BulkPricePlan {
  const before: PriceSnapshot = {
    price: item.price,
    regionalPrices: sortRows(dropBlankRegionRows(item.regionPrices)),
  };
  // regional percentages are taken from the item's current base price when no override exists
  const nextBase = update.base === undefined ? item.price : applyPriceChange(item.price, update.base);
  const rowsByRegion = new Map(item.regionPrices.map((row) => [row.region, { ...row }]));
  for (const region of shopRegions) {
    const change = update.regions?.[region];
    if (change === undefined) continue;
    const row = rowsByRegion.get(region) ?? { region, price: null, hidden: false };
    // a regional price of 0 would make the item free in that region
    row.price = Math.max(1, applyPriceChange(row.price ?? item.price, change));
    rowsByRegion.set(region, row);
  }
  const after: PriceSnapshot = {
    price: nextBase,
    regionalPrices: sortRows(dropBlankRegionRows([...rowsByRegion.values()])),
  };
  return {
    id: item.id,
    name: item.name,
    changed: JSON.stringify(before) !== JSON.stringify(after),
    before,
    after,
  };
}
