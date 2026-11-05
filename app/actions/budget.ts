"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { auditLog } from "@/lib/audit";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";
import { budgetCategories, formatCents, parseDollarsToCents } from "@/lib/budget";
import { syncAirtableHours, syncHcb } from "@/lib/services/budget.service";
import { postBudgetReminder } from "@/lib/services/budgetReminder.service";

export type BudgetActionState = { error?: string; ok?: string };

const budgetPath = "/admin/budget";

async function requireSuperadmin() {
  const user = await getCurrentUserWithRole();
  if (!user || !hasRole(user.role, "SUPERADMIN")) return null;
  return user;
}

function audit(actor: string, action: string, entityId: string, description: string, afterValue?: unknown) {
  return auditLog({
    entityType: "BudgetEntry",
    entityId,
    action,
    actor,
    actorType: "ADMIN",
    description,
    afterValue,
  });
}

export async function syncBudgetAction(): Promise<BudgetActionState> {
  const user = await requireSuperadmin();
  if (!user) return { error: "Only superadmins can sync the budget." };

  const quota = await rateLimitIdentifier(`budget-sync:${user.id}`, RATE_LIMITS.orders);
  if (!quota.allowed) return { error: "Too many syncs. Try again in a minute." };

  const [hcb, airtable] = await Promise.all([syncHcb(), syncAirtableHours()]);
  revalidatePath(budgetPath);

  const parts = [
    hcb.ok ? `HCB: ${hcb.created} new, ${hcb.updated} refreshed` : `HCB: ${hcb.error}`,
    airtable.ok ? `Airtable: ${airtable.hours}h across ${airtable.records} records` : `Airtable: ${airtable.error}`,
  ];
  return hcb.ok || airtable.ok ? { ok: parts.join(" · ") } : { error: parts.join(" · ") };
}

const expenseSchema = z.object({
  memo: z.string().trim().min(2, "Describe the entry").max(200),
  amount: z.string().trim().min(1, "Enter an amount"),
  direction: z.enum(["out", "in"]),
  category: z.enum(budgetCategories),
  occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  note: z.string().trim().max(500).optional(),
});

export async function addBudgetEntryAction(
  _previous: BudgetActionState,
  formData: FormData,
): Promise<BudgetActionState> {
  const user = await requireSuperadmin();
  if (!user) return { error: "Only superadmins can add expenses." };

  const parsed = expenseSchema.safeParse({
    memo: formData.get("memo"),
    amount: formData.get("amount"),
    direction: formData.get("direction"),
    category: formData.get("category"),
    occurredOn: formData.get("occurredOn"),
    note: formData.get("note") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid entry" };

  const cents = parseDollarsToCents(parsed.data.amount);
  if (cents === null || cents <= 0) return { error: "Enter a positive dollar amount like 12.50" };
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
      createdById: user.id,
    },
  });
  await audit(user.id, "BUDGET_ENTRY_CREATED", entry.id, `Added ${formatCents(amountCents)}: ${entry.memo}`, {
    amountCents,
    category: entry.category,
  });
  revalidatePath(budgetPath);
  return { ok: `Added ${formatCents(amountCents, { sign: true })}` };
}

const idSchema = z.string().min(1).max(64);
const categorySchema = z.enum(budgetCategories);
const reasonSchema = z.string().trim().max(200).optional();

export async function setBudgetCategoryAction(id: string, category: string): Promise<BudgetActionState> {
  const user = await requireSuperadmin();
  if (!user) return { error: "Only superadmins can edit the budget." };
  const parsedId = idSchema.safeParse(id);
  const parsedCategory = categorySchema.safeParse(category);
  if (!parsedId.success || !parsedCategory.success) return { error: "Invalid category" };

  const updated = await prisma.budgetEntry.updateMany({
    where: { id: parsedId.data },
    data: { category: parsedCategory.data, categoryLocked: true },
  });
  if (updated.count === 0) return { error: "Entry not found" };
  await audit(user.id, "BUDGET_ENTRY_CATEGORIZED", parsedId.data, `Set category to ${parsedCategory.data}`);
  revalidatePath(budgetPath);
  return { ok: "Category updated" };
}

export async function setBudgetEntryExcludedAction(
  id: string,
  excluded: boolean,
  reason?: string,
): Promise<BudgetActionState> {
  const user = await requireSuperadmin();
  if (!user) return { error: "Only superadmins can edit the budget." };
  const parsedId = idSchema.safeParse(id);
  const parsedReason = reasonSchema.safeParse(reason);
  if (!parsedId.success || !parsedReason.success) return { error: "Invalid entry" };

  const updated = await prisma.budgetEntry.updateMany({
    where: { id: parsedId.data },
    data: excluded
      ? { excludedAt: new Date(), excludedById: user.id, excludeReason: parsedReason.data || "dummy entry" }
      : { excludedAt: null, excludedById: null, excludeReason: null },
  });
  if (updated.count === 0) return { error: "Entry not found" };
  await audit(
    user.id,
    excluded ? "BUDGET_ENTRY_EXCLUDED" : "BUDGET_ENTRY_RESTORED",
    parsedId.data,
    excluded ? `Removed from totals: ${parsedReason.data || "dummy entry"}` : "Restored to totals",
  );
  revalidatePath(budgetPath);
  return { ok: excluded ? "Removed from totals" : "Restored" };
}

export async function deleteManualBudgetEntryAction(id: string): Promise<BudgetActionState> {
  const user = await requireSuperadmin();
  if (!user) return { error: "Only superadmins can edit the budget." };
  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) return { error: "Invalid entry" };

  // hcb rows would come back on the next sync, so only hand-added rows can be deleted
  const deleted = await prisma.budgetEntry.deleteMany({
    where: { id: parsedId.data, source: "MANUAL" },
  });
  if (deleted.count === 0) return { error: "Only manual entries can be deleted. Remove HCB rows from totals instead." };
  await audit(user.id, "BUDGET_ENTRY_DELETED", parsedId.data, "Deleted manual entry");
  revalidatePath(budgetPath);
  return { ok: "Deleted" };
}

export async function setOrderExcludedAction(
  shopOrderId: string,
  excluded: boolean,
  reason?: string,
): Promise<BudgetActionState> {
  const user = await requireSuperadmin();
  if (!user) return { error: "Only superadmins can edit the budget." };
  const parsedId = idSchema.safeParse(shopOrderId);
  const parsedReason = reasonSchema.safeParse(reason);
  if (!parsedId.success || !parsedReason.success) return { error: "Invalid order" };

  const order = await prisma.shopOrder.findUnique({ where: { id: parsedId.data }, select: { id: true } });
  if (!order) return { error: "Order not found" };

  if (excluded) {
    await prisma.budgetOrderExclusion.upsert({
      where: { shopOrderId: parsedId.data },
      create: { shopOrderId: parsedId.data, reason: parsedReason.data || "dummy order", excludedById: user.id },
      update: { reason: parsedReason.data || "dummy order", excludedById: user.id },
    });
  } else {
    await prisma.budgetOrderExclusion.deleteMany({ where: { shopOrderId: parsedId.data } });
  }
  await auditLog({
    entityType: "ShopOrder",
    entityId: parsedId.data,
    action: excluded ? "BUDGET_ORDER_EXCLUDED" : "BUDGET_ORDER_RESTORED",
    actor: user.id,
    actorType: "ADMIN",
    description: excluded ? "Removed order from budget totals" : "Restored order to budget totals",
  });
  revalidatePath(budgetPath);
  return { ok: excluded ? "Order removed from totals" : "Order restored" };
}

export async function sendBudgetReminderAction(): Promise<BudgetActionState> {
  const user = await requireSuperadmin();
  if (!user) return { error: "Only superadmins can send reminders." };
  const quota = await rateLimitIdentifier(`budget-reminder:${user.id}`, RATE_LIMITS.feedback);
  if (!quota.allowed) return { error: "Too many reminders. Try again later." };

  const result = await postBudgetReminder({ force: true });
  if (result.off) return { error: "Set SLACK_BOT_TOKEN and SLACK_BUDGET_CHANNEL_ID to send reminders." };
  if ("error" in result) return { error: `Slack: ${result.error}` };
  return { ok: "Posted the budget check-in to Slack" };
}
