import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { maxCostCents, isHttpsUrl } from "@/lib/shop-cost";
import { shopRegions } from "@/lib/shop-regions";
import {
  setShopItemCost,
  setShopItemRegionCost,
} from "@/lib/services/shop-cost-admin.service";
import { revalidateShopPaths } from "./shop-tools";
import { requireMcpScope, toolResult } from "./shared";
import type { McpActor } from "./shared";
import {
  assertWriteAllowed,
  rethrowExpected,
  toShopActor,
} from "./write-guards";

const costCents = z
  .int()
  .min(0, "Cost can't be negative")
  .max(maxCostCents, "Cost is too high")
  .nullable();

const itemCostSchema = z
  .object({
    id: z.string().min(1),
    costCents: costCents.optional(),
    sourcingUrl: z
      .string()
      .trim()
      .refine(
        (value) => value === "" || isHttpsUrl(value),
        "Sourcing link must be an https URL",
      )
      .nullable()
      .optional(),
    sourcingNotes: z
      .string()
      .trim()
      .max(1000, "Sourcing notes are too long")
      .nullable()
      .optional(),
    separateQueue: z.boolean().optional(),
    dryRun: z.boolean().optional(),
  })
  .refine(
    (edit) =>
      edit.costCents !== undefined ||
      edit.sourcingUrl !== undefined ||
      edit.sourcingNotes !== undefined ||
      edit.separateQueue !== undefined,
    {
      message:
        "Give at least one of costCents, sourcingUrl, sourcingNotes or separateQueue",
    },
  );

const regionCostSchema = z.object({
  id: z.string().min(1),
  region: z.enum(shopRegions),
  costCents,
  dryRun: z.boolean().optional(),
});

export function registerShopCostWriteTools(
  server: McpServer,
  actor: McpActor,
): void {
  requireMcpScope(actor, "admin:write");
  const shopActor = toShopActor(actor);

  server.registerTool(
    "set_shop_item_cost",
    {
      description:
        "Set an item's internal cost in cents per unit (null clears it), its sourcing link (https) and notes, and whether it is fulfilled in the separate passport and ID queue. Fields not given keep their value. Costs are admin-only and never shown to makers. Use dryRun to preview. Returns before and after.",
      inputSchema: itemCostSchema,
    },
    async ({ id, dryRun, ...edit }) => {
      await assertWriteAllowed(actor.tokenId);
      try {
        const outcome = await setShopItemCost(
          shopActor,
          id,
          edit,
          dryRun ?? false,
        );
        if (outcome.changed && !outcome.dryRun) revalidateShopPaths();
        return toolResult(outcome);
      } catch (err) {
        rethrowExpected(err);
      }
    },
  );

  server.registerTool(
    "set_shop_item_region_cost",
    {
      description:
        "Set or clear (null) one region's internal cost override in cents per unit. The override wins over the item's cost for buyers in that region. Prices and hidden flags are left alone. Use dryRun to preview. Returns before and after.",
      inputSchema: regionCostSchema,
    },
    async ({ id, region, costCents: nextCost, dryRun }) => {
      await assertWriteAllowed(actor.tokenId);
      try {
        const outcome = await setShopItemRegionCost(
          shopActor,
          id,
          region,
          nextCost,
          dryRun ?? false,
        );
        if (outcome.changed && !outcome.dryRun) revalidateShopPaths();
        return toolResult(outcome);
      } catch (err) {
        rethrowExpected(err);
      }
    },
  );
}
