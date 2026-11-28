import { z } from "zod";
import type { BudgetEntry, Prisma, Role } from "@/generated/prisma/client";
import { auditLog } from "@/lib/audit";
import { budgetCategories, formatCents, parseDollarsToCents } from "@/lib/budget";
import { hasRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { syncAirtableHours, syncHcb } from "./budget.service";
import type { AirtableHoursResult, HcbSyncResult } from "./budget.service";

export type BudgetActor = { id: string; role: Role };

export class BudgetAdminError extends Error {}

const dateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");

export const budgetEntryFields = {
  memo: z.string().trim().min(2, "Describe the entry").max(200),
  category: z.enum(budgetCategories),
  occurredOn: dateText,
  note: z.string().trim().max(500).optional(),
};

const entryInputSchema = z.object({
  ...budgetEntryFields,
  amount: z.string().trim().min(1, "Enter an amount"),
  direction: z.enum(["out", "in"]),
});

export type NewBudgetEntryInput = z.input<typeof entryInputSchema>;

const idSchema = z.string().min(1).max(64);
const categorySchema = z.enum(budgetCategories);
const reasonSchema = z.string().trim().max(200).optional();

export function assertBudgetSuperadmin(actor: BudgetActor): void {
  if (!hasRole(actor.role, "SUPERADMIN")) {
    throw new BudgetAdminError("Only superadmins can edit the budget.");
  }
}

function audit(
  actor: BudgetActor,
  action: string,
  entityId: string,
  description: string,
  values: { beforeValue?: unknown; afterValue?: unknown } = {},
) {
  return auditLog({
    entityType: "BudgetEntry",
    entityId,
    action,
    actor: actor.id,
    actorType: "ADMIN",
    description,
    ...values,
  });
}

export function serializeBudgetEntry(entry: BudgetEntry) {
  return {
    id: entry.id,
    source: entry.source,
    memo: entry.memo,
    amountCents: entry.amountCents,
    category: entry.category,
    categoryLocked: entry.categoryLocked,
    occurredOn: entry.occurredOn.toISOString().slice(0, 10),
    pending: entry.pending,
    receiptMissing: entry.receiptMissing,
    note: entry.note,
    excluded: entry.excludedAt !== null,
    excludeReason: entry.excludeReason,
    createdAt: entry.createdAt.toISOString(),
  };
}

export type SerializedBudgetEntry = ReturnType<typeof serializeBudgetEntry>;

export async function addBudgetEntry(actor: BudgetActor, input: NewBudgetEntryInput) {
  assertBudgetSuperadmin(actor);
  const parsed = entryInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new BudgetAdminError(parsed.error.issues[0]?.message ?? "Invalid entry");
  }
  const cents = parseDollarsToCents(parsed.data.amount);
  if (cents === null || cents <= 0) {
    throw new BudgetAdminError("Enter a positive dollar amount like 12.50");
  }
  const amountCents = parsed.data.direction === "out" ? -cents : cents;

  const entry = await prisma.budgetEntry.create({
    data: {
      source: "MANUAL",
      memo: parsed.data.memo,
      amountCents,
      category: parsed.data.category,
      categoryLocked: true,
      occurredOn: new Date(`${parsed.data.occurredOn}T00:00:00Z`),
      note: parsed.data.note ?? null,
      createdById: actor.id,
    },
  });
  await audit(
    actor,
    "BUDGET_ENTRY_CREATED",
    entry.id,
    `Added ${formatCents(amountCents)}: ${entry.memo}`,
    { afterValue: { amountCents, category: entry.category } },
  );
  return { entry, amountCents };
}

export async function setBudgetEntryCategory(actor: BudgetActor, id: string, category: string) {
  assertBudgetSuperadmin(actor);
  const parsedId = idSchema.safeParse(id);
  const parsedCategory = categorySchema.safeParse(category);
  if (!parsedId.success || !parsedCategory.success) throw new BudgetAdminError("Invalid category");

  const existing = await prisma.budgetEntry.findUnique({ where: { id: parsedId.data } });
  const updated = await prisma.budgetEntry.updateMany({
    where: { id: parsedId.data },
    data: { category: parsedCategory.data, categoryLocked: true },
  });
  if (updated.count === 0) throw new BudgetAdminError("Entry not found");
  const before = { category: existing?.category ?? null, categoryLocked: existing?.categoryLocked ?? null };
  const after = { category: parsedCategory.data, categoryLocked: true };
  await audit(actor, "BUDGET_ENTRY_CATEGORIZED", parsedId.data, `Set category to ${parsedCategory.data}`, {
    beforeValue: before,
    afterValue: after,
  });
  return { id: parsedId.data, before, after };
}

export async function setBudgetEntryExcluded(
  actor: BudgetActor,
  id: string,
  excluded: boolean,
  reason?: string,
) {
  assertBudgetSuperadmin(actor);
  const parsedId = idSchema.safeParse(id);
  const parsedReason = reasonSchema.safeParse(reason);
  if (!parsedId.success || !parsedReason.success) throw new BudgetAdminError("Invalid entry");

  const existing = await prisma.budgetEntry.findUnique({ where: { id: parsedId.data } });
  const excludeReason = parsedReason.data || "dummy entry";
  const updated = await prisma.budgetEntry.updateMany({
    where: { id: parsedId.data },
    data: excluded
      ? { excludedAt: new Date(), excludedById: actor.id, excludeReason }
      : { excludedAt: null, excludedById: null, excludeReason: null },
  });
  if (updated.count === 0) throw new BudgetAdminError("Entry not found");
  const before = {
    excluded: existing ? existing.excludedAt !== null : null,
    excludeReason: existing?.excludeReason ?? null,
  };
  const after = { excluded, excludeReason: excluded ? excludeReason : null };
  await audit(
    actor,
    excluded ? "BUDGET_ENTRY_EXCLUDED" : "BUDGET_ENTRY_RESTORED",
    parsedId.data,
    excluded ? `Removed from totals: ${excludeReason}` : "Restored to totals",
    { beforeValue: before, afterValue: after },
  );
  return { id: parsedId.data, before, after };
}

export async function deleteManualBudgetEntry(actor: BudgetActor, id: string) {
  assertBudgetSuperadmin(actor);
  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) throw new BudgetAdminError("Invalid entry");

  const existing = await prisma.budgetEntry.findUnique({ where: { id: parsedId.data } });
  // hcb rows would come back on the next sync, so only hand-added rows can be deleted
  const deleted = await prisma.budgetEntry.deleteMany({
    where: { id: parsedId.data, source: "MANUAL" },
  });
  if (deleted.count === 0) {
    throw new BudgetAdminError("Only manual entries can be deleted. Remove HCB rows from totals instead.");
  }
  await audit(actor, "BUDGET_ENTRY_DELETED", parsedId.data, "Deleted manual entry", {
    beforeValue: existing ? serializeBudgetEntry(existing) : undefined,
  });
  return { id: parsedId.data, before: existing ? serializeBudgetEntry(existing) : null };
}

export async function setBudgetOrderExcluded(
  actor: BudgetActor,
  shopOrderId: string,
  excluded: boolean,
  reason?: string,
) {
  assertBudgetSuperadmin(actor);
  const parsedId = idSchema.safeParse(shopOrderId);
  const parsedReason = reasonSchema.safeParse(reason);
  if (!parsedId.success || !parsedReason.success) throw new BudgetAdminError("Invalid order");

  const order = await prisma.shopOrder.findUnique({ where: { id: parsedId.data }, select: { id: true } });
  if (!order) throw new BudgetAdminError("Order not found");

  const existing = await prisma.budgetOrderExclusion.findUnique({
    where: { shopOrderId: parsedId.data },
  });
  const excludeReason = parsedReason.data || "dummy order";
  if (excluded) {
    await prisma.budgetOrderExclusion.upsert({
      where: { shopOrderId: parsedId.data },
      create: { shopOrderId: parsedId.data, reason: excludeReason, excludedById: actor.id },
      update: { reason: excludeReason, excludedById: actor.id },
    });
  } else {
    await prisma.budgetOrderExclusion.deleteMany({ where: { shopOrderId: parsedId.data } });
  }
  const before = { excluded: existing !== null, reason: existing?.reason ?? null };
  const after = { excluded, reason: excluded ? excludeReason : null };
  await auditLog({
    entityType: "ShopOrder",
    entityId: parsedId.data,
    action: excluded ? "BUDGET_ORDER_EXCLUDED" : "BUDGET_ORDER_RESTORED",
    actor: actor.id,
    actorType: "ADMIN",
    description: excluded ? "Removed order from budget totals" : "Restored order to budget totals",
    beforeValue: before,
    afterValue: after,
  });
  return { shopOrderId: parsedId.data, before, after };
}

export type BudgetSyncOutcome = {
  ok: boolean;
  message: string;
  hcb: HcbSyncResult;
  airtable: AirtableHoursResult;
};

export async function runBudgetSync(): Promise<BudgetSyncOutcome> {
  const [hcb, airtable] = await Promise.all([syncHcb(), syncAirtableHours()]);
  const parts = [
    hcb.ok ? `HCB: ${hcb.created} new, ${hcb.updated} refreshed` : `HCB: ${hcb.error}`,
    airtable.ok
      ? `Airtable: ${airtable.hours}h across ${airtable.records} records`
      : `Airtable: ${airtable.error}`,
  ];
  return { ok: hcb.ok || airtable.ok, message: parts.join(" · "), hcb, airtable };
}

export const budgetEntryFilterSchema = z.object({
  category: z.enum(budgetCategories).optional(),
  source: z.enum(["HCB", "MANUAL"]).optional(),
  from: dateText.optional(),
  to: dateText.optional(),
  excluded: z.boolean().optional(),
  limit: z.int().min(1).max(100).default(25),
  cursor: z.string().min(1).max(64).optional(),
});

export type BudgetEntryFilter = z.input<typeof budgetEntryFilterSchema>;

export async function listBudgetEntries(input: BudgetEntryFilter) {
  const filter = budgetEntryFilterSchema.parse(input);
  const where: Prisma.BudgetEntryWhereInput = {};
  if (filter.category) where.category = filter.category;
  if (filter.source) where.source = filter.source;
  if (filter.excluded !== undefined) where.excludedAt = filter.excluded ? { not: null } : null;
  if (filter.from || filter.to) {
    where.occurredOn = {
      ...(filter.from ? { gte: new Date(`${filter.from}T00:00:00Z`) } : {}),
      ...(filter.to ? { lte: new Date(`${filter.to}T00:00:00Z`) } : {}),
    };
  }
  const rows = await prisma.budgetEntry.findMany({
    where,
    orderBy: [{ occurredOn: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    take: filter.limit + 1,
    ...(filter.cursor ? { cursor: { id: filter.cursor }, skip: 1 } : {}),
  });
  const hasMore = rows.length > filter.limit;
  const items = rows.slice(0, filter.limit);
  return {
    items: items.map(serializeBudgetEntry),
    nextCursor: hasMore ? (items.at(-1)?.id ?? null) : null,
  };
}
