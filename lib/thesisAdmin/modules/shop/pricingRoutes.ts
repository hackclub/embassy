import {
  renameShopCategory,
  listShopCategories,
} from "@/lib/services/shop-category-admin.service";
import {
  bulkUpdateShopPrices,
  replaceShopItemRegionPrices,
} from "@/lib/services/shop-pricing-admin.service";
import { adjustShopItemStock } from "@/lib/services/shop-stock-admin.service";
import type { BulkItemUpdate, PriceSnapshot } from "@/lib/shop-bulk-pricing";
import { isShopRegion, shopRegions } from "@/lib/shop-regions";
import { stampAmount, stampField } from "../../currency";
import { forbidden, invalid } from "../../errors";
import { prisma } from "@/lib/prisma";
import { isEmbassyOnlyCategory, isEmbassyOnlyItem } from "../orders/serialize";
import { defineRoute } from "../../module";
import { serviceActor, staffActor } from "../../staffActor";
import { viaServices } from "../../serviceErrors";
import { ok } from "../../types";
import { fields, optional, type Field } from "../../validation";
import { regionRowsField } from "./fields";
import { auditItem, loadItem } from "./itemRoutes";
import { serializeItem } from "./serialize";
import type { PricedRow } from "@/lib/shop-bulk-pricing";

const maxBulkChanges = 500;
const uncategorisedKey = "_uncategorised";

interface BulkChange {
  itemId: string;
  region: string | null;
  price: number;
}

function bulkChangesField(): Field<BulkChange[]> {
  return {
    optional: false,
    parse: (value) => {
      if (
        !Array.isArray(value) ||
        value.length === 0 ||
        value.length > maxBulkChanges
      ) {
        throw invalid(
          `changes must hold 1 to ${maxBulkChanges} changes.`,
          "changes",
        );
      }
      return value.map((entry, index) => {
        const name = `changes[${index}]`;
        if (typeof entry !== "object" || entry === null) {
          throw invalid(`${name} must be an object.`, "changes");
        }
        const row = entry as Record<string, unknown>;
        for (const key of Object.keys(row)) {
          if (!["item_id", "region", "price"].includes(key)) {
            throw invalid(`${name}.${key} is not a known field.`, "changes");
          }
        }
        const itemId = fields
          .string({ max: 64 })
          .parse(row.item_id, `${name}.item_id`);
        const region = row.region ?? null;
        if (
          region !== null &&
          (typeof region !== "string" || !isShopRegion(region))
        ) {
          throw invalid(
            `${name}.region must be null or one of: ${shopRegions.join(", ")}.`,
            "changes",
          );
        }
        const price = stampField().parse(row.price, `${name}.price`);
        return { itemId, region: region as string | null, price };
      });
    },
  };
}

function groupChanges(changes: readonly BulkChange[]): BulkItemUpdate[] {
  const updates = new Map<
    string,
    {
      id: string;
      base?: { price: number };
      regions: Record<string, { price: number }>;
    }
  >();
  const seen = new Set<string>();
  for (const change of changes) {
    const key = `${change.itemId}:${change.region ?? "base"}`;
    if (seen.has(key))
      throw invalid("Each item and region can only appear once.", "changes");
    seen.add(key);
    const update = updates.get(change.itemId) ?? {
      id: change.itemId,
      regions: {},
    };
    if (change.region === null) update.base = { price: change.price };
    else update.regions[change.region] = { price: change.price };
    updates.set(change.itemId, update);
  }
  return [...updates.values()].map((update) => ({
    id: update.id,
    ...(update.base ? { base: update.base } : {}),
    ...(Object.keys(update.regions).length > 0
      ? { regions: update.regions }
      : {}),
  })) as BulkItemUpdate[];
}

function priceAt(
  snapshot: PriceSnapshot,
  region: string | null,
): number | null {
  if (region === null) return snapshot.price;
  return (
    snapshot.regionalPrices.find((row) => row.region === region)?.price ?? null
  );
}

const asAmount = (price: number | null) =>
  price === null ? null : stampAmount(price);

export const pricingRoutes = [
  defineRoute<object, { regions: PricedRow[] }>({
    method: "PUT",
    pattern: "/shop/items/:id/regions",
    action: "regions",
    body: { regions: regionRowsField() },
    handler: async (context) => {
      const id = context.params.id as string;
      const actor = await staffActor(context);
      await viaServices(() =>
        replaceShopItemRegionPrices(
          serviceActor(actor),
          id,
          context.body.regions,
        ),
      );
      await auditItem(context, "THESIS_SHOP_ITEM_REGIONS_SET", id, {
        regions: context.body.regions.map((row) => row.region),
      });
      return ok({ item: serializeItem(await loadItem(id)) });
    },
  }),
  defineRoute<object, { delta: number; reason: string }>({
    method: "POST",
    pattern: "/shop/items/:id/stock",
    action: "stock",
    body: {
      delta: fields.integer({ min: -1_000_000, max: 1_000_000 }),
      reason: fields.string({ min: 3, max: 500 }),
    },
    handler: async (context) => {
      const id = context.params.id as string;
      if (context.body.delta === 0)
        throw invalid("delta cannot be zero.", "delta");
      const actor = await staffActor(context);
      const result = await viaServices(() =>
        adjustShopItemStock(serviceActor(actor), id, context.body.delta),
      );
      await auditItem(context, "THESIS_SHOP_ITEM_STOCK_ADJUSTED", id, {
        delta: context.body.delta,
        reason: context.body.reason,
        stock: result.stock,
      });
      return ok({ item: serializeItem(await loadItem(id)) });
    },
  }),
  defineRoute({
    method: "GET",
    pattern: "/shop/categories",
    action: "categories",
    handler: async () => {
      const summaries = await listShopCategories();
      return ok({
        data: summaries.map((summary) => ({
          key: summary.category ?? uncategorisedKey,
          label: summary.category ?? "Uncategorised",
          items: summary.itemCount,
        })),
      });
    },
  }),
  defineRoute<object, { label: string; dryRun: boolean | undefined }>({
    method: "PATCH",
    pattern: "/shop/categories/:key",
    action: "categories",
    body: {
      label: fields.string({ max: 40 }),
      dryRun: optional(fields.boolean()),
    },
    handler: async (context) => {
      const key = context.params.key as string;
      if (key === uncategorisedKey)
        throw invalid("Uncategorised items have no category to rename.", "key");
      // the rename matches case-insensitively, so check the items it would touch, not the key
      const touched = await prisma.shopItem.findMany({
        where: { category: { equals: key.trim(), mode: "insensitive" } },
        select: { separateQueue: true, category: true },
      });
      if (
        isEmbassyOnlyCategory(key) ||
        isEmbassyOnlyCategory(context.body.label) ||
        touched.some(isEmbassyOnlyItem)
      )
        throw forbidden(
          "Passport and Hack Club ID items are managed in Embassy only.",
        );
      const dryRun = context.body.dryRun ?? false;
      const actor = await staffActor(context);
      const result = await viaServices(() =>
        renameShopCategory(
          serviceActor(actor),
          key,
          context.body.label,
          dryRun,
        ),
      );
      if (!dryRun && result.changed) {
        await auditItem(context, "THESIS_SHOP_CATEGORY_RENAMED", key, {
          to: result.to,
          items: result.items.length,
        });
      }
      return ok({
        changed: result.changed,
        dry_run: result.dryRun,
        from: result.from,
        to: result.to,
        items: result.items,
      });
    },
  }),
  defineRoute<object, { changes: BulkChange[]; dryRun: boolean | undefined }>({
    method: "POST",
    pattern: "/shop/prices/bulk",
    action: "prices_bulk",
    body: {
      changes: bulkChangesField(),
      dryRun: optional(fields.boolean()),
    },
    handler: async (context) => {
      const dryRun = context.body.dryRun ?? false;
      const actor = await staffActor(context);
      const outcome = await viaServices(() =>
        bulkUpdateShopPrices(
          serviceActor(actor),
          groupChanges(context.body.changes),
          dryRun,
        ),
      );
      const byItem = new Map(
        outcome.results.map((result) => [result.id, result]),
      );
      if (!dryRun && outcome.changedCount > 0) {
        await auditItem(context, "THESIS_SHOP_PRICES_BULK", "bulk", {
          items: outcome.changedCount,
        });
      }
      return ok({
        changes: context.body.changes.map((change) => {
          const result = byItem.get(change.itemId);
          return {
            item_id: change.itemId,
            region: change.region,
            before: asAmount(
              result ? priceAt(result.before, change.region) : null,
            ),
            after: asAmount(
              result ? priceAt(result.after, change.region) : null,
            ),
          };
        }),
      });
    },
  }),
];
