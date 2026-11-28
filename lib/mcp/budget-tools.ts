import type { McpServer } from "@modelcontextprotocol/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { budgetCategories, budgetRates, zinePayoutPerHourCents } from "@/lib/budget";
import { prisma } from "@/lib/prisma";
import { loadBudgetOverview, syncStateId } from "@/lib/services/budget.service";
import {
  addBudgetEntry,
  assertBudgetSuperadmin,
  budgetEntryFields,
  budgetEntryFilterSchema,
  deleteManualBudgetEntry,
  listBudgetEntries,
  runBudgetSync,
  serializeBudgetEntry,
  setBudgetEntryCategory,
  setBudgetEntryExcluded,
  setBudgetOrderExcluded,
} from "@/lib/services/budget-admin.service";
import { iso, requireMcpScope, toolResult } from "./shared";
import type { McpActor } from "./shared";
import { assertWriteAllowed, rethrowExpected, toBudgetActor } from "./write-guards";

const flaggedOrderLimit = 50;

function revalidateBudgetPaths(): void {
  try {
    revalidatePath("/admin/budget");
  } catch {
    // outside a next request (tests, scripts) there is no cache to refresh
  }
}

function serializeSyncState(
  state: Awaited<ReturnType<typeof prisma.budgetSyncState.findUnique>>,
) {
  return {
    hcbSyncedAt: iso(state?.hcbSyncedAt),
    hcbBalanceCents: state?.hcbBalanceCents ?? null,
    hcbTotalRaisedCents: state?.hcbTotalRaisedCents ?? null,
    hcbError: state?.hcbError ?? null,
    airtableHours: state?.airtableHours ?? null,
    airtableRecords: state?.airtableRecords ?? null,
    airtableSyncedAt: iso(state?.airtableSyncedAt),
    airtableError: state?.airtableError ?? null,
  };
}

const entryId = z.string().min(1).max(64);
const reason = z.string().trim().max(200).optional();

export function registerBudgetReadTools(server: McpServer, actor: McpActor): void {
  requireMcpScope(actor, "admin:read");
  const budgetActor = toBudgetActor(actor);

  server.registerTool(
    "get_budget_overview",
    {
      description:
        "The program budget: shipped hours, income, payout and external budgets, spend by category, wallet liabilities, headroom, projected savings, last sync state, and any excluded or overpaid shop orders. Amounts are in cents. Superadmin only.",
      inputSchema: z.object({}),
    },
    async () => {
      assertBudgetSuperadmin(budgetActor);
      const overview = await loadBudgetOverview();
      const flagged = overview.orderRows.filter((order) => order.excluded || order.overpaid);
      return toolResult({
        summary: overview.summary,
        rates: { ...budgetRates, zinePayoutPerHourCents },
        syncState: serializeSyncState(overview.state),
        database: overview.database,
        walletCredits: overview.walletCredits,
        walletHolders: overview.walletHolders,
        entryCount: overview.entries.length,
        orderCounts: {
          total: overview.orderRows.length,
          pending: overview.orderRows.filter((order) => order.status === "PENDING").length,
          fulfilled: overview.orderRows.filter((order) => order.status === "FULFILLED").length,
          excluded: overview.orderRows.filter((order) => order.excluded).length,
          overpaid: overview.orderRows.filter((order) => order.overpaid).length,
        },
        flaggedOrders: flagged.slice(0, flaggedOrderLimit),
        flaggedOrdersTruncated: flagged.length > flaggedOrderLimit,
      });
    },
  );

  server.registerTool(
    "list_budget_entries",
    {
      description:
        "List budget ledger entries newest first. Filter by category, source (HCB or MANUAL), a from/to date (YYYY-MM-DD, inclusive) and whether they are excluded from totals. Pass the returned nextCursor as cursor for the next page. Superadmin only.",
      inputSchema: budgetEntryFilterSchema,
    },
    async (args) => {
      assertBudgetSuperadmin(budgetActor);
      return toolResult(await listBudgetEntries(args));
    },
  );
}

export function registerBudgetWriteTools(server: McpServer, actor: McpActor): void {
  requireMcpScope(actor, "admin:write");
  const budgetActor = toBudgetActor(actor);

  server.registerTool(
    "add_budget_entry",
    {
      description:
        "Add a manual ledger entry. amount is a positive dollar amount like 12.50, direction says whether money went out or came in. The category is locked so a sync never overrides it. Superadmin only.",
      inputSchema: z.object({
        ...budgetEntryFields,
        amount: z.union([z.string().trim().min(1), z.number()]),
        direction: z.enum(["out", "in"]),
      }),
    },
    async ({ amount, ...rest }) => {
      await assertWriteAllowed(actor.tokenId);
      try {
        const { entry } = await addBudgetEntry(budgetActor, { ...rest, amount: String(amount) });
        revalidateBudgetPaths();
        return toolResult({ before: null, after: serializeBudgetEntry(entry) });
      } catch (err) {
        rethrowExpected(err);
      }
    },
  );

  server.registerTool(
    "set_budget_entry_category",
    {
      description: `Recategorise a ledger entry (${budgetCategories.join(", ")}) and lock it against syncs. Returns before and after. Superadmin only.`,
      inputSchema: z.object({ id: entryId, category: z.enum(budgetCategories) }),
    },
    async ({ id, category }) => {
      await assertWriteAllowed(actor.tokenId);
      try {
        const result = await setBudgetEntryCategory(budgetActor, id, category);
        revalidateBudgetPaths();
        return toolResult(result);
      } catch (err) {
        rethrowExpected(err);
      }
    },
  );

  server.registerTool(
    "set_budget_entry_excluded",
    {
      description:
        "Remove a ledger entry from the budget totals (for example a dummy entry) or restore it. Returns before and after. Superadmin only.",
      inputSchema: z.object({ id: entryId, excluded: z.boolean(), reason }),
    },
    async ({ id, excluded, reason: why }) => {
      await assertWriteAllowed(actor.tokenId);
      try {
        const result = await setBudgetEntryExcluded(budgetActor, id, excluded, why);
        revalidateBudgetPaths();
        return toolResult(result);
      } catch (err) {
        rethrowExpected(err);
      }
    },
  );

  server.registerTool(
    "delete_manual_budget_entry",
    {
      description:
        "Permanently delete a manually added ledger entry. HCB rows can't be deleted, exclude them instead. Returns the deleted entry as before. Superadmin only.",
      inputSchema: z.object({ id: entryId }),
    },
    async ({ id }) => {
      await assertWriteAllowed(actor.tokenId);
      try {
        const result = await deleteManualBudgetEntry(budgetActor, id);
        revalidateBudgetPaths();
        return toolResult({ ...result, after: null });
      } catch (err) {
        rethrowExpected(err);
      }
    },
  );

  server.registerTool(
    "set_budget_order_excluded",
    {
      description:
        "Remove a shop order from the budget totals (a dummy or test order) or restore it. Returns before and after. Superadmin only.",
      inputSchema: z.object({ shopOrderId: entryId, excluded: z.boolean(), reason }),
    },
    async ({ shopOrderId, excluded, reason: why }) => {
      await assertWriteAllowed(actor.tokenId);
      try {
        const result = await setBudgetOrderExcluded(budgetActor, shopOrderId, excluded, why);
        revalidateBudgetPaths();
        return toolResult(result);
      } catch (err) {
        rethrowExpected(err);
      }
    },
  );

  server.registerTool(
    "sync_budget",
    {
      description:
        "Pull the latest HCB transactions and Airtable shipped hours into the budget. A source that isn't configured reports its own error and the other still runs. Returns the sync state before and after. Superadmin only.",
      inputSchema: z.object({}),
    },
    async () => {
      await assertWriteAllowed(actor.tokenId);
      try {
        assertBudgetSuperadmin(budgetActor);
        const before = await prisma.budgetSyncState.findUnique({ where: { id: syncStateId } });
        const outcome = await runBudgetSync();
        const after = await prisma.budgetSyncState.findUnique({ where: { id: syncStateId } });
        revalidateBudgetPaths();
        return toolResult({
          ok: outcome.ok,
          message: outcome.message,
          hcb: outcome.hcb,
          airtable: outcome.airtable,
          before: serializeSyncState(before),
          after: serializeSyncState(after),
        });
      } catch (err) {
        rethrowExpected(err);
      }
    },
  );
}
