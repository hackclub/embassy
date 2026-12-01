import { prisma } from "@/lib/prisma";
import { callSlack } from "@/lib/slack-api";
import { getBaseUrl } from "@/lib/base-url";
import { dayKeyUTC } from "@/lib/daily-streak";
import { buildBudgetReminderMessage } from "@/lib/budgetReminder";
import { loadBudgetOverview } from "./budget.service";

export type BudgetReminderResult =
  | { off: true }
  | { off: false; day: string; alreadyPosted: true }
  | { off: false; day: string; posted: true }
  | { off: false; day: string; error: string };

export function budgetChannelId(): string {
  return process.env.SLACK_BUDGET_CHANNEL_ID?.trim() ?? "";
}

export async function buildCurrentBudgetReminder(now = new Date()) {
  const overview = await loadBudgetOverview();
  const live = overview.entries.filter((entry) => entry.excludedAt === null);
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  return buildBudgetReminderMessage({
    summary: overview.summary,
    balanceCents: overview.state?.hcbBalanceCents ?? null,
    missingReceipts: live.filter((entry) => entry.receiptMissing && entry.amountCents < 0).length,
    uncategorized: live.filter((entry) => entry.category === "OTHER").length,
    newSinceYesterday: live.filter((entry) => entry.createdAt >= yesterday).length,
    pageUrl: `${getBaseUrl()}/admin/budget`,
  });
}

export async function postBudgetReminder(
  options: { now?: Date; force?: boolean } = {},
): Promise<BudgetReminderResult> {
  const token = process.env.SLACK_BOT_TOKEN?.trim();
  const channel = budgetChannelId();
  if (!token || !channel) return { off: true };

  const now = options.now ?? new Date();
  const day = dayKeyUTC(now);

  if (!options.force) {
    // claim the day before posting so overlapping cron runs post once
    const claimed = await prisma.budgetReminderPost
      .create({ data: { day } })
      .then(() => true)
      .catch(() => false);
    if (!claimed) return { off: false, day, alreadyPosted: true };
  }

  try {
    const message = await buildCurrentBudgetReminder(now);
    await callSlack(token, "chat.postMessage", {
      channel,
      text: message.text,
      blocks: message.blocks,
      unfurl_links: false,
      unfurl_media: false,
    });
    return { off: false, day, posted: true };
  } catch (error) {
    if (!options.force) {
      await prisma.budgetReminderPost.delete({ where: { day } }).catch(() => undefined);
    }
    return { off: false, day, error: error instanceof Error ? error.message : "slack_failed" };
  }
}
