import { hasRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { dropBlankRegionRows, toRegionRows } from "@/lib/shop-region-input";
import { shopRegions } from "@/lib/shop-regions";
import type { ShopRegion } from "@/lib/shop-regions";
import { ShopAdminError, updateShopItem } from "./shop-admin.service";
import type { ShopAdminActor } from "./shop-admin.service";

export interface ItemCostEdit {
  costCents?: number | null;
  sourcingUrl?: string | null;
  sourcingNotes?: string | null;
  separateQueue?: boolean;
}

export interface CostSnapshot {
  costCents: number | null;
  sourcingUrl: string | null;
  sourcingNotes: string | null;
  separateQueue: boolean;
  regionCosts: { region: ShopRegion; costCents: number }[];
}

export type CostWriteResult = {
  changed: boolean;
  dryRun: boolean;
  id: string;
  name: string;
  before: CostSnapshot;
  after: CostSnapshot;
};

const costSelect = {
  id: true,
  name: true,
  costCents: true,
  sourcingUrl: true,
  sourcingNotes: true,
  separateQueue: true,
  regionPrices: {
    select: { region: true, price: true, hidden: true, costCents: true },
  },
} as const;

function assertAdmin(actor: ShopAdminActor): void {
  if (!hasRole(actor.role, "ADMIN")) {
    throw new ShopAdminError("forbidden", "You need admin access.");
  }
}

async function loadCostItem(id: string) {
  const item = await prisma.shopItem.findUnique({
    where: { id },
    select: costSelect,
  });
  if (!item)
    throw new ShopAdminError("not_found", "That item no longer exists.");
  return item;
}

type LoadedCostItem = Awaited<ReturnType<typeof loadCostItem>>;

function snapshotOf(
  item: LoadedCostItem,
  edit: ItemCostEdit = {},
): CostSnapshot {
  const regionCosts = toRegionRows(item.regionPrices)
    .flatMap((row) =>
      row.costCents == null
        ? []
        : [{ region: row.region, costCents: row.costCents }],
    )
    .sort(
      (left, right) =>
        shopRegions.indexOf(left.region) - shopRegions.indexOf(right.region),
    );
  return {
    costCents:
      edit.costCents === undefined ? (item.costCents ?? null) : edit.costCents,
    sourcingUrl:
      edit.sourcingUrl === undefined
        ? (item.sourcingUrl ?? null)
        : edit.sourcingUrl || null,
    sourcingNotes:
      edit.sourcingNotes === undefined
        ? (item.sourcingNotes ?? null)
        : edit.sourcingNotes || null,
    separateQueue: edit.separateQueue ?? item.separateQueue ?? false,
    regionCosts,
  };
}

function result(
  item: LoadedCostItem,
  before: CostSnapshot,
  after: CostSnapshot,
  dryRun: boolean,
): CostWriteResult {
  return {
    changed: JSON.stringify(before) !== JSON.stringify(after),
    dryRun,
    id: item.id,
    name: item.name,
    before,
    after,
  };
}

export async function setShopItemCost(
  actor: ShopAdminActor,
  id: string,
  edit: ItemCostEdit,
  dryRun: boolean,
): Promise<CostWriteResult> {
  assertAdmin(actor);
  const item = await loadCostItem(id);
  const outcome = result(
    item,
    snapshotOf(item),
    snapshotOf(item, edit),
    dryRun,
  );
  if (outcome.changed && !dryRun) await updateShopItem(actor, id, edit);
  return outcome;
}

export async function setShopItemRegionCost(
  actor: ShopAdminActor,
  id: string,
  region: ShopRegion,
  costCents: number | null,
  dryRun: boolean,
): Promise<CostWriteResult> {
  assertAdmin(actor);
  const item = await loadCostItem(id);
  const rows = toRegionRows(item.regionPrices);
  const current = rows.find((row) => row.region === region);
  const nextRows = dropBlankRegionRows([
    ...rows.filter((row) => row.region !== region),
    {
      region,
      price: current?.price ?? null,
      hidden: current?.hidden ?? false,
      costCents,
    },
  ]);
  const before = snapshotOf(item);
  const after: CostSnapshot = {
    ...before,
    regionCosts: nextRows
      .flatMap((row) =>
        row.costCents == null
          ? []
          : [{ region: row.region, costCents: row.costCents }],
      )
      .sort(
        (left, right) =>
          shopRegions.indexOf(left.region) - shopRegions.indexOf(right.region),
      ),
  };
  const outcome = result(item, before, after, dryRun);
  if (outcome.changed && !dryRun) {
    await updateShopItem(actor, id, {
      regionalPrices: nextRows.map((row) => ({
        region: row.region,
        price: row.price,
        hidden: row.hidden,
        costCents: row.costCents ?? null,
      })),
    });
  }
  return outcome;
}
