import type { SlackMessage } from "@/lib/slack";
import { formatCents, type BudgetSummary } from "@/lib/budget";

export type BudgetReminderInput = {
  summary: BudgetSummary;
  balanceCents: number | null;
  missingReceipts: number;
  uncategorized: number;
  newSinceYesterday: number;
  pageUrl: string | null;
};

export function budgetWarnings(input: BudgetReminderInput): string[] {
  const warnings: string[] = [];
  if (input.summary.payoutHeadroomCents < 0) {
    warnings.push(
      `Payouts are ${formatCents(-input.summary.payoutHeadroomCents)} over the $4.50/h budget.`,
    );
  }
  if (input.summary.externalHeadroomCents < 0) {
    warnings.push(
      `External expenses are ${formatCents(-input.summary.externalHeadroomCents)} over the $0.50/h budget.`,
    );
  }
  if (input.summary.finesCents > 0) {
    warnings.push(`Fines so far: ${formatCents(input.summary.finesCents)}.`);
  }
  if (input.missingReceipts > 0) {
    warnings.push(
      `${input.missingReceipts} HCB transaction${input.missingReceipts === 1 ? " is" : "s are"} missing a receipt.`,
    );
  }
  if (input.uncategorized > 0) {
    warnings.push(
      `${input.uncategorized} entr${input.uncategorized === 1 ? "y needs" : "ies need"} a category.`,
    );
  }
  return warnings;
}

export function buildBudgetReminderMessage(input: BudgetReminderInput): SlackMessage {
  const { summary } = input;
  const warnings = budgetWarnings(input);
  const lines = [
    `*Shipped hours:* ${summary.shippedHours.toFixed(1)}h`,
    `*HCB balance:* ${input.balanceCents == null ? "unknown" : formatCents(input.balanceCents)}`,
    `*Projected savings:* ${formatCents(summary.projectedSavingsCents)} of ${formatCents(summary.savingsTargetCents)} target`,
    `*Payout headroom:* ${formatCents(summary.payoutHeadroomCents)}`,
    `*External headroom:* ${formatCents(summary.externalHeadroomCents)}`,
  ];
  if (input.newSinceYesterday > 0) {
    lines.push(`*New transactions since yesterday:* ${input.newSinceYesterday}`);
  }

  const text = [
    "Daily budget check-in",
    ...lines,
    ...(warnings.length > 0 ? ["", "Needs attention:", ...warnings.map((line) => `• ${line}`)] : []),
  ].join("\n");

  const blocks: SlackMessage["blocks"] = [
    { type: "header", text: { type: "plain_text", text: "Daily budget check-in" } },
    { type: "section", text: { type: "mrkdwn", text: lines.join("\n") } },
  ];
  if (warnings.length > 0) {
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: `:warning: *Needs attention*\n${warnings.map((line) => `• ${line}`).join("\n")}`,
      },
    });
  } else {
    blocks.push({
      type: "context",
      elements: [{ type: "mrkdwn", text: "Nothing needs attention today." }],
    });
  }
  if (input.pageUrl) {
    blocks.push({
      type: "context",
      elements: [{ type: "mrkdwn", text: `<${input.pageUrl}|Open the budget page>` }],
    });
  }
  return { text, blocks };
}
