import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  listShopCategories,
  maxCategoryLength,
  renameShopCategory,
} from "@/lib/services/shop-category-admin.service";
import { revalidateShopPaths } from "./shop-tools";
import { requireMcpScope, toolResult } from "./shared";
import type { McpActor } from "./shared";
import { assertWriteAllowed, rethrowExpected, toShopActor } from "./write-guards";

const renameSchema = z.object({
  from: z.string().trim().min(1),
  to: z.string().trim().max(maxCategoryLength, "Category is too long").nullable(),
  dryRun: z.boolean().optional(),
});

export function registerShopCategoryReadTools(server: McpServer, actor: McpActor): void {
  requireMcpScope(actor, "admin:read");

  server.registerTool(
    "list_shop_categories",
    {
      description:
        "List every shop category with how many items use it and how many of those are active. category null is the uncategorised items.",
      inputSchema: z.object({}),
    },
    async () => toolResult({ categories: await listShopCategories() }),
  );
}

export function registerShopCategoryWriteTools(server: McpServer, actor: McpActor): void {
  requireMcpScope(actor, "admin:write");
  const shopActor = toShopActor(actor);

  server.registerTool(
    "rename_shop_category",
    {
      description:
        "Rename a category on every item that has it (matched case-insensitively), merge it into an existing one, or clear it with to null. To set one item's category use update_shop_item. The passport queue is the separateQueue flag, not the category, so renaming never moves orders between queues. Use dryRun to preview. Returns the items changed.",
      inputSchema: renameSchema,
    },
    async ({ from, to, dryRun }) => {
      await assertWriteAllowed(actor.tokenId);
      try {
        const outcome = await renameShopCategory(shopActor, from, to, dryRun ?? false);
        if (outcome.changed && !outcome.dryRun) revalidateShopPaths();
        return toolResult(outcome);
      } catch (err) {
        rethrowExpected(err);
      }
    },
  );
}
