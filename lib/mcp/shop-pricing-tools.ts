import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { bulkPriceInputSchema } from "@/lib/shop-bulk-pricing";
import { regionalPriceListSchema, dropBlankRegionRows } from "@/lib/shop-region-input";
import { shopRegions } from "@/lib/shop-regions";
import {
  bulkUpdateShopPrices,
  loadShopPricingGrid,
  replaceShopItemRegionPrices,
  setShopItemPrice,
  setShopItemRegionPrice,
} from "@/lib/services/shop-pricing-admin.service";
import { revalidateShopPaths } from "./shop-tools";
import { requireMcpScope, toolResult } from "./shared";
import type { McpActor } from "./shared";
import { assertWriteAllowed, rethrowExpected, toShopActor } from "./write-guards";

const price = z.int().min(0, "Price can't be negative");
const regionalPrice = z.int().min(1, "Regional price must be at least 1");

const regionPriceSchema = z
  .object({
    id: z.string().min(1),
    region: z.enum(shopRegions),
    price: regionalPrice.nullable().optional(),
    hidden: z.boolean().optional(),
    clear: z.boolean().optional(),
  })
  .refine(
    (edit) => edit.clear === true || edit.price !== undefined || edit.hidden !== undefined,
    { message: "Give a price, hidden, or clear" },
  )
  .refine((edit) => !edit.clear || (edit.price === undefined && edit.hidden === undefined), {
    message: "clear can't be combined with price or hidden",
  });

export function registerShopPricingReadTools(server: McpServer, actor: McpActor): void {
  requireMcpScope(actor, "admin:read");

  server.registerTool(
    "list_shop_pricing",
    {
      description:
        "The whole price grid in one call: every shop item with its base price and, for each region (us, ca, gb, eu, in, au, other), the override, whether it is hidden, and the effective price a maker there pays.",
      inputSchema: z.object({ activeOnly: z.boolean().optional() }),
    },
    async ({ activeOnly }) => {
      const items = await loadShopPricingGrid({ activeOnly });
      return toolResult({ regions: [...shopRegions], items });
    },
  );
}

export function registerShopPricingWriteTools(server: McpServer, actor: McpActor): void {
  requireMcpScope(actor, "admin:write");
  const shopActor = toShopActor(actor);

  server.registerTool(
    "set_shop_item_price",
    {
      description:
        "Set an item's base price in credits (whole number, never negative). Regional overrides are left alone. Returns the before and after prices.",
      inputSchema: z.object({ id: z.string().min(1), price }),
    },
    async ({ id, price: nextPrice }) => {
      await assertWriteAllowed(actor.tokenId);
      try {
        const result = await setShopItemPrice(shopActor, id, nextPrice);
        if (result.changed) revalidateShopPaths();
        return toolResult(result);
      } catch (err) {
        rethrowExpected(err);
      }
    },
  );

  server.registerTool(
    "set_shop_item_region_price",
    {
      description:
        "Change one region on one item. price sets an override (null falls back to the base price), hidden hides the item in that region, clear removes the region's row entirely. Fields not given keep their current value. Returns before and after.",
      inputSchema: regionPriceSchema,
    },
    async ({ id, region, ...edit }) => {
      await assertWriteAllowed(actor.tokenId);
      try {
        const result = await setShopItemRegionPrice(shopActor, id, region, edit);
        if (result.changed) revalidateShopPaths();
        return toolResult(result);
      } catch (err) {
        rethrowExpected(err);
      }
    },
  );

  server.registerTool(
    "set_shop_item_region_prices",
    {
      description:
        "Replace an item's whole set of regional prices in one atomic write. Regions not listed lose their override. Blank rows (null price, not hidden) are dropped. Pass an empty list to clear every override. Returns before and after.",
      inputSchema: z.object({ id: z.string().min(1), regionalPrices: regionalPriceListSchema }),
    },
    async ({ id, regionalPrices }) => {
      await assertWriteAllowed(actor.tokenId);
      try {
        const rows = dropBlankRegionRows(
          regionalPrices.map((row) => ({ ...row, hidden: row.hidden ?? false })),
        );
        const result = await replaceShopItemRegionPrices(shopActor, id, rows);
        if (result.changed) revalidateShopPaths();
        return toolResult(result);
      } catch (err) {
        rethrowExpected(err);
      }
    },
  );

  server.registerTool(
    "bulk_update_shop_prices",
    {
      description:
        "Change prices on many items at once. Each update names an item id and a base and/or regions change, where a change is either { price } (absolute) or { percent } (for example -10 for ten percent off, rounded to whole credits). A regional percent starts from the region's override, or the base price when there is none. Use dryRun to get the before and after without writing. All ids are checked before anything is written; each item then saves atomically.",
      inputSchema: bulkPriceInputSchema,
    },
    async ({ updates, dryRun }) => {
      await assertWriteAllowed(actor.tokenId);
      try {
        const outcome = await bulkUpdateShopPrices(shopActor, updates, dryRun ?? false);
        if (!outcome.dryRun && outcome.changedCount > 0) revalidateShopPaths();
        return toolResult(outcome);
      } catch (err) {
        rethrowExpected(err);
      }
    },
  );
}
