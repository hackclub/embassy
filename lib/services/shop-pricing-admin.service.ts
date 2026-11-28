import { hasRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { planItemPriceChange } from "@/lib/shop-bulk-pricing";
import type {
  BulkItemUpdate,
  BulkPricePlan,
  PricedItem,
  PricedRow,
  PriceSnapshot,
} from "@/lib/shop-bulk-pricing";
import { checkStampCost, resolveInternalCost, worstStampCheck } from "@/lib/shop-cost";
import { resolveItemPrice } from "@/lib/shop-pricing";
import { dropBlankRegionRows, toRegionRows } from "@/lib/shop-region-input";
import { shopRegions } from "@/lib/shop-regions";
import type { ShopRegion } from "@/lib/shop-regions";
import { ShopAdminError, updateShopItem } from "./shop-admin.service";
import type { ShopAdminActor } from "./shop-admin.service";

export interface RegionPriceEdit {
  price?: number | null;
  hidden?: boolean;
  clear?: boolean;
}

export type PriceWriteResult = {
  changed: boolean;
  id: string;
  name: string;
  before: PriceSnapshot;
  after: PriceSnapshot;
};

function assertAdmin(actor: ShopAdminActor): void {
  if (!hasRole(actor.role, "ADMIN")) {
    throw new ShopAdminError("forbidden", "You need admin access.");
  }
}

function toPricedItem(item: {
  id: string;
  name: string;
  price: number;
  regionPrices: { region: string; price: number | null; hidden: boolean }[];
}): PricedItem {
  return {
    id: item.id,
    name: item.name,
    price: item.price,
    regionPrices: toRegionRows(item.regionPrices),
  };
}

async function loadPricedItem(id: string): Promise<PricedItem> {
  const item = await prisma.shopItem.findUnique({
    where: { id },
    select: { id: true, name: true, price: true, regionPrices: true },
  });
  if (!item) throw new ShopAdminError("not_found", "That item no longer exists.");
  return toPricedItem(item);
}

async function applyPlan(actor: ShopAdminActor, plan: BulkPricePlan): Promise<PriceWriteResult> {
  if (plan.changed) {
    await updateShopItem(actor, plan.id, {
      price: plan.after.price,
      regionalPrices: plan.after.regionalPrices,
    });
  }
  return { changed: plan.changed, id: plan.id, name: plan.name, before: plan.before, after: plan.after };
}

export async function setShopItemPrice(
  actor: ShopAdminActor,
  id: string,
  price: number,
): Promise<PriceWriteResult> {
  assertAdmin(actor);
  const item = await loadPricedItem(id);
  return applyPlan(actor, planItemPriceChange(item, { id, base: { price } }));
}

function byRegionOrder(left: PricedRow, right: PricedRow): number {
  return shopRegions.indexOf(left.region) - shopRegions.indexOf(right.region);
}

function buildPlan(item: PricedItem, rows: PricedRow[]): BulkPricePlan {
  const before: PriceSnapshot = {
    price: item.price,
    regionalPrices: dropBlankRegionRows(item.regionPrices).sort(byRegionOrder),
  };
  const after: PriceSnapshot = {
    price: item.price,
    regionalPrices: dropBlankRegionRows(rows).sort(byRegionOrder),
  };
  return {
    id: item.id,
    name: item.name,
    changed: JSON.stringify(before) !== JSON.stringify(after),
    before,
    after,
  };
}

export async function setShopItemRegionPrice(
  actor: ShopAdminActor,
  id: string,
  region: ShopRegion,
  edit: RegionPriceEdit,
): Promise<PriceWriteResult> {
  assertAdmin(actor);
  const item = await loadPricedItem(id);
  const others = item.regionPrices.filter((row) => row.region !== region);
  const current = item.regionPrices.find((row) => row.region === region);
  const nextRow: PricedRow = edit.clear
    ? { region, price: null, hidden: false }
    : {
        region,
        price: edit.price === undefined ? (current?.price ?? null) : edit.price,
        hidden: edit.hidden ?? current?.hidden ?? false,
      };
  return applyPlan(actor, buildPlan(item, [...others, nextRow]));
}

export async function replaceShopItemRegionPrices(
  actor: ShopAdminActor,
  id: string,
  rows: PricedRow[],
): Promise<PriceWriteResult> {
  assertAdmin(actor);
  return applyPlan(actor, buildPlan(await loadPricedItem(id), rows));
}

export async function bulkUpdateShopPrices(
  actor: ShopAdminActor,
  updates: BulkItemUpdate[],
  dryRun: boolean,
): Promise<{ dryRun: boolean; changedCount: number; results: PriceWriteResult[] }> {
  assertAdmin(actor);
  const ids = updates.map((update) => update.id);
  if (new Set(ids).size !== ids.length) {
    throw new ShopAdminError("invalid", "Each item can only appear once per call.");
  }
  const rows = await prisma.shopItem.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, price: true, regionPrices: true },
  });
  const itemsById = new Map(rows.map((row) => [row.id, toPricedItem(row)]));
  const missing = ids.filter((id) => !itemsById.has(id));
  if (missing.length > 0) {
    throw new ShopAdminError("not_found", `Unknown item ids: ${missing.join(", ")}. Nothing was changed.`);
  }

  const plans = updates.map((update) => {
    const item = itemsById.get(update.id);
    if (!item) throw new ShopAdminError("not_found", "That item no longer exists.");
    return planItemPriceChange(item, update);
  });

  const results: PriceWriteResult[] = [];
  for (const plan of plans) {
    results.push(
      dryRun
        ? { changed: plan.changed, id: plan.id, name: plan.name, before: plan.before, after: plan.after }
        : await applyPlan(actor, plan),
    );
  }
  return { dryRun, changedCount: results.filter((result) => result.changed).length, results };
}

export async function loadShopPricingGrid(options: { activeOnly?: boolean } = {}) {
  const rows = await prisma.shopItem.findMany({
    where: options.activeOnly ? { isActive: true } : {},
    orderBy: [{ isPinned: "desc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      price: true,
      stock: true,
      isActive: true,
      isPinned: true,
      costCents: true,
      sourcingUrl: true,
      sourcingNotes: true,
      separateQueue: true,
      regionPrices: { select: { region: true, price: true, hidden: true, costCents: true } },
    },
  });
  return rows.map((row) => {
    const item = toPricedItem(row);
    const itemCost = row.costCents ?? null;
    const worstCheck = worstStampCheck({ costCents: itemCost, price: row.price }, item.regionPrices);
    return {
      id: row.id,
      name: row.name,
      isActive: row.isActive,
      isPinned: row.isPinned,
      stock: row.stock,
      basePrice: row.price,
      costCents: itemCost,
      sourcingUrl: row.sourcingUrl ?? null,
      sourcingNotes: row.sourcingNotes ?? null,
      separateQueue: row.separateQueue ?? false,
      stampCheck: worstCheck,
      overZineCeiling: worstCheck === "overZine",
      overNormalRate: worstCheck === "overNormal" || worstCheck === "overZine",
      regions: shopRegions.map((region) => {
        const override = item.regionPrices.find((candidate) => candidate.region === region);
        const resolved = resolveItemPrice(row.price, item.regionPrices, region);
        return {
          region,
          override: override?.price ?? null,
          hidden: resolved.status === "hidden",
          effectivePrice: resolved.status === "priced" ? resolved.price : null,
          costOverride: override?.costCents ?? null,
          effectiveCostCents: resolveInternalCost({ costCents: itemCost }, item.regionPrices, region),
          stampCheck: checkStampCost(
            resolveInternalCost({ costCents: itemCost }, item.regionPrices, region),
            resolved.status === "priced" ? resolved.price : row.price,
          ),
        };
      }),
    };
  });
}
