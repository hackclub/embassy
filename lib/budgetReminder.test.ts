import { describe, expect, it } from "bun:test";
import { summarizeBudget } from "./budget";
import { budgetWarnings, buildBudgetReminderMessage, type BudgetReminderInput } from "./budgetReminder";

function input(overrides: Partial<BudgetReminderInput> = {}): BudgetReminderInput {
  return {
    summary: summarizeBudget({ shippedHours: 100, entries: [], fulfilledOrderCents: 0, pendingOrderCents: 0, walletCredits: 0 }),
    balanceCents: 48291,
    missingReceipts: 0,
    uncategorized: 0,
    newSinceYesterday: 0,
    pageUrl: "http://localhost:3000/admin/budget",
    ...overrides,
  };
}

describe("budget reminder", () => {
  it("has no warnings when everything is in budget", () => {
    expect(budgetWarnings(input())).toEqual([]);
    const message = buildBudgetReminderMessage(input());
    expect(message.text).toContain("$482.91");
    expect(JSON.stringify(message.blocks)).toContain("Nothing needs attention");
  });

  it("warns about overspend, fines, receipts and categories", () => {
    const summary = summarizeBudget({
      shippedHours: 1,
      fulfilledOrderCents: 1000,
      pendingOrderCents: 0,
      walletCredits: 0,
      entries: [
        { amountCents: -100, category: "EXTERNAL", excluded: false },
        { amountCents: -2500, category: "FINE", excluded: false },
      ],
    });
    const warnings = budgetWarnings(input({ summary, missingReceipts: 2, uncategorized: 1 }));
    expect(warnings).toEqual([
      "Payouts are $5.50 over the $4.50/h budget.",
      "External expenses are $0.50 over the $0.50/h budget.",
      "Fines so far: $25.00.",
      "2 HCB transactions are missing a receipt.",
      "1 entry needs a category.",
    ]);
  });

  it("links the page when a url is known", () => {
    const blocks = JSON.stringify(buildBudgetReminderMessage(input()).blocks);
    expect(blocks).toContain("<http://localhost:3000/admin/budget|Open the budget page>");
    const without = JSON.stringify(buildBudgetReminderMessage(input({ pageUrl: null })).blocks);
    expect(without).not.toContain("Open the budget page");
  });
});
