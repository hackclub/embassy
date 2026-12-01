"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";
import { formatCents } from "@/lib/budget";
import {
  addBudgetEntry,
  BudgetAdminError,
  deleteManualBudgetEntry,
  runBudgetSync,
  setBudgetEntryCategory,
  setBudgetEntryExcluded,
  setBudgetOrderExcluded,
  type NewBudgetEntryInput,
} from "@/lib/services/budget-admin.service";
import { postBudgetReminder } from "@/lib/services/budgetReminder.service";

export type BudgetActionState = { error?: string; ok?: string };

const budgetPath = "/admin/budget";

async function requireSuperadmin() {
  const user = await getCurrentUserWithRole();
  if (!user || !hasRole(user.role, "SUPERADMIN")) return null;
  return user;
}

async function runBudgetWrite(run: () => Promise<string>): Promise<BudgetActionState> {
  try {
    const ok = await run();
    revalidatePath(budgetPath);
    return { ok };
  } catch (error) {
    if (error instanceof BudgetAdminError) return { error: error.message };
    throw error;
  }
}

export async function syncBudgetAction(): Promise<BudgetActionState> {
  const user = await requireSuperadmin();
  if (!user) return { error: "Only superadmins can sync the budget." };

  const quota = await rateLimitIdentifier(`budget-sync:${user.id}`, RATE_LIMITS.orders);
  if (!quota.allowed) return { error: "Too many syncs. Try again in a minute." };

  const outcome = await runBudgetSync();
  revalidatePath(budgetPath);
  return outcome.ok ? { ok: outcome.message } : { error: outcome.message };
}

export async function addBudgetEntryAction(
  _previous: BudgetActionState,
  formData: FormData,
): Promise<BudgetActionState> {
  const user = await requireSuperadmin();
  if (!user) return { error: "Only superadmins can add expenses." };

  return runBudgetWrite(async () => {
    const { amountCents } = await addBudgetEntry(user, {
      memo: String(formData.get("memo") ?? ""),
      amount: String(formData.get("amount") ?? ""),
      direction: formData.get("direction") as NewBudgetEntryInput["direction"],
      category: formData.get("category") as NewBudgetEntryInput["category"],
      occurredOn: String(formData.get("occurredOn") ?? ""),
      note: String(formData.get("note") || "") || undefined,
    });
    return `Added ${formatCents(amountCents, { sign: true })}`;
  });
}

export async function setBudgetCategoryAction(id: string, category: string): Promise<BudgetActionState> {
  const user = await requireSuperadmin();
  if (!user) return { error: "Only superadmins can edit the budget." };
  return runBudgetWrite(async () => {
    await setBudgetEntryCategory(user, id, category);
    return "Category updated";
  });
}

export async function setBudgetEntryExcludedAction(
  id: string,
  excluded: boolean,
  reason?: string,
): Promise<BudgetActionState> {
  const user = await requireSuperadmin();
  if (!user) return { error: "Only superadmins can edit the budget." };
  return runBudgetWrite(async () => {
    await setBudgetEntryExcluded(user, id, excluded, reason);
    return excluded ? "Removed from totals" : "Restored";
  });
}

export async function deleteManualBudgetEntryAction(id: string): Promise<BudgetActionState> {
  const user = await requireSuperadmin();
  if (!user) return { error: "Only superadmins can edit the budget." };
  return runBudgetWrite(async () => {
    await deleteManualBudgetEntry(user, id);
    return "Deleted";
  });
}

export async function setOrderExcludedAction(
  shopOrderId: string,
  excluded: boolean,
  reason?: string,
): Promise<BudgetActionState> {
  const user = await requireSuperadmin();
  if (!user) return { error: "Only superadmins can edit the budget." };
  return runBudgetWrite(async () => {
    await setBudgetOrderExcluded(user, shopOrderId, excluded, reason);
    return excluded ? "Order removed from totals" : "Order restored";
  });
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
