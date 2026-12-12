import type { BudgetEntry } from "@/generated/prisma/client";
import { budgetCategories } from "@/lib/budget";
import { prisma } from "@/lib/prisma";
import { RATE_LIMITS, rateLimitIdentifier } from "@/lib/rate-limit";
import {
  addBudgetEntry,
  deleteManualBudgetEntry,
  runBudgetSync,
  setBudgetEntryCategory,
  setBudgetEntryExcluded,
  setBudgetOrderExcluded,
} from "@/lib/services/budget-admin.service";
import { conflict, invalid, notFound, ApiError } from "../../errors";
import { defineModule, defineRoute } from "../../module";
import { serviceActor, staffActor } from "../../staffActor";
import { viaServices } from "../../serviceErrors";
import { created, ok } from "../../types";
import { fields, optional } from "../../validation";

export function serializeEntry(entry: BudgetEntry) {
  return {
    id: entry.id,
    source: entry.source,
    memo: entry.memo,
    amount_cents: entry.amountCents,
    category: entry.category,
    category_locked: entry.categoryLocked,
    occurred_on: entry.occurredOn.toISOString().slice(0, 10),
    pending: entry.pending,
    receipt_missing: entry.receiptMissing,
    note: entry.note,
    excluded: entry.excludedAt !== null,
    exclude_reason: entry.excludeReason,
    created_at: entry.createdAt.toISOString(),
  };
}

async function loadEntry(id: string) {
  const entry = await prisma.budgetEntry.findUnique({ where: { id } });
  if (!entry) throw notFound("Entry not found");
  return entry;
}

const categoryField = fields.oneOf(budgetCategories);

export const budgetModule = defineModule({
  key: "budget",
  actions: [
    "entries",
    "categorize",
    "exclude",
    "delete",
    "exclude_order",
    "sync",
  ],
  superadminActions: [
    "entries",
    "categorize",
    "exclude",
    "delete",
    "exclude_order",
    "sync",
  ],
  routes: [
    defineRoute<
      object,
      {
        occurredOn: string;
        memo: string;
        amountCents: number;
        category: (typeof budgetCategories)[number];
      }
    >({
      method: "POST",
      pattern: "/budget/entries",
      action: "entries",
      minRole: "superadmin",
      body: {
        occurredOn: fields.string({ min: 10, max: 10 }),
        memo: fields.string({ min: 2, max: 200 }),
        amountCents: fields.integer({
          min: -100_000_000_000,
          max: 100_000_000_000,
        }),
        category: categoryField,
      },
      handler: async (context) => {
        const { occurredOn, memo, amountCents, category } = context.body;
        if (amountCents === 0)
          throw invalid("amount_cents cannot be zero.", "amount_cents");
        const actor = await staffActor(context);
        const { entry } = await viaServices(() =>
          addBudgetEntry(serviceActor(actor), {
            memo,
            amount: (Math.abs(amountCents) / 100).toFixed(2),
            direction: amountCents < 0 ? "out" : "in",
            category,
            occurredOn,
          }),
        );
        await context.audit({
          entityType: "BudgetEntry",
          entityId: entry.id,
          action: "THESIS_BUDGET_ENTRY_CREATED",
          after: { amountCents, category },
        });
        return created({ entry: serializeEntry(entry) });
      },
    }),
    defineRoute<
      object,
      {
        category: (typeof budgetCategories)[number] | undefined;
        excluded: boolean | undefined;
        excludeReason: string | undefined;
      }
    >({
      method: "PATCH",
      pattern: "/budget/entries/:id",
      action: "categorize",
      minRole: "superadmin",
      body: {
        category: optional(categoryField),
        excluded: optional(fields.boolean()),
        excludeReason: optional(fields.string({ max: 200 })),
      },
      handler: async (context) => {
        const id = context.params.id as string;
        const { category, excluded, excludeReason } = context.body;
        if (category === undefined && excluded === undefined) {
          throw invalid("Send category or excluded.", "body");
        }
        if (excludeReason !== undefined && excluded === undefined) {
          throw invalid("exclude_reason needs excluded.", "exclude_reason");
        }
        await loadEntry(id);
        const actor = await staffActor(context);
        if (category !== undefined) {
          await viaServices(() =>
            setBudgetEntryCategory(serviceActor(actor), id, category),
          );
        }
        if (excluded !== undefined) {
          await viaServices(() =>
            setBudgetEntryExcluded(
              serviceActor(actor),
              id,
              excluded,
              excludeReason,
            ),
          );
        }
        await context.audit({
          entityType: "BudgetEntry",
          entityId: id,
          action: "THESIS_BUDGET_ENTRY_UPDATED",
          after: { category: category ?? null, excluded: excluded ?? null },
        });
        return ok({ entry: serializeEntry(await loadEntry(id)) });
      },
    }),
    defineRoute({
      method: "DELETE",
      pattern: "/budget/entries/:id",
      action: "delete",
      minRole: "superadmin",
      handler: async (context) => {
        const id = context.params.id as string;
        const entry = serializeEntry(await loadEntry(id));
        const actor = await staffActor(context);
        await viaServices(() =>
          deleteManualBudgetEntry(serviceActor(actor), id),
        );
        await context.audit({
          entityType: "BudgetEntry",
          entityId: id,
          action: "THESIS_BUDGET_ENTRY_DELETED",
        });
        return ok({ entry });
      },
    }),
    defineRoute<object, { excluded: boolean; reason: string }>({
      method: "POST",
      pattern: "/budget/orders/:id/exclude",
      action: "exclude_order",
      minRole: "superadmin",
      body: { excluded: fields.boolean(), reason: fields.string({ max: 200 }) },
      handler: async (context) => {
        const id = context.params.id as string;
        const { excluded, reason } = context.body;
        const actor = await staffActor(context);
        await viaServices(() =>
          setBudgetOrderExcluded(serviceActor(actor), id, excluded, reason),
        );
        await context.audit({
          entityType: "ShopOrder",
          entityId: id,
          action: "THESIS_BUDGET_ORDER_EXCLUSION",
          after: { excluded },
        });
        return ok({
          order: { id, excluded, reason: excluded ? reason : null },
        });
      },
    }),
    defineRoute({
      method: "POST",
      pattern: "/budget/sync",
      action: "sync",
      minRole: "superadmin",
      handler: async (context) => {
        const actor = await staffActor(context);
        const quota = await rateLimitIdentifier(
          `budget-sync:${actor.auditActor}`,
          RATE_LIMITS.orders,
        );
        if (!quota.allowed) {
          throw new ApiError(
            "rate_limited",
            "Too many syncs. Try again in a minute.",
          );
        }
        const outcome = await runBudgetSync();
        if (!outcome.ok)
          throw conflict(
            "The budget sync failed. Check the HCB and Airtable settings.",
          );
        await context.audit({
          entityType: "BudgetEntry",
          entityId: "sync",
          action: "THESIS_BUDGET_SYNCED",
        });
        return ok({ synced_at: new Date().toISOString() });
      },
    }),
  ],
});
