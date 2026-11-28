import { CREDITS_PER_HOUR, zineCreditsPerHour } from "@/lib/constants";

export const budgetCategories = [
  "INCOME",
  "FULFILLMENT",
  "EXTERNAL",
  "FINE",
  "TRANSFER",
  "OTHER",
] as const;

export type BudgetCategoryName = (typeof budgetCategories)[number];

export const budgetRates = {
  incomePerHourCents: 850,
  payoutPerHourCents: 450,
  externalPerHourCents: 50,
} as const;

export const stampValueCents = budgetRates.payoutPerHourCents / CREDITS_PER_HOUR;
export const zinePayoutPerHourCents = zineCreditsPerHour * stampValueCents;

export const savingsPerHourCents =
  budgetRates.incomePerHourCents -
  budgetRates.payoutPerHourCents -
  budgetRates.externalPerHourCents;

export function categorizeHcbTransaction(input: {
  type: string;
  memo: string;
  amountCents: number;
}): BudgetCategoryName {
  if (input.type === "card_grant") return "FULFILLMENT";
  if (/\b(fine|fined|penalty)\b/i.test(input.memo)) return "FINE";
  if (input.amountCents > 0) return "INCOME";
  if (input.type === "transfer") return "TRANSFER";
  return "EXTERNAL";
}

export function orderValueCents(order: {
  creditsSpent: number;
  quantity: number;
  grantAmountCents: number | null;
  actualCostCents?: number | null;
  fallbackGrantCents?: number | null;
  itemCostCents?: number | null;
}): number {
  if (order.actualCostCents != null) return order.actualCostCents;
  if (order.fallbackGrantCents != null) return order.fallbackGrantCents;
  const units = Math.max(1, order.quantity);
  if (order.grantAmountCents != null && order.grantAmountCents > 0) {
    return order.grantAmountCents * units;
  }
  if (order.itemCostCents != null && order.itemCostCents > 0) {
    return order.itemCostCents * units;
  }
  return creditsToCents(order.creditsSpent);
}

export function isOverpaidOrder(order: { creditsSpent: number; quantity: number; listPrice: number }): boolean {
  const expected = order.listPrice * Math.max(1, order.quantity);
  return order.creditsSpent > Math.max(expected * 2, expected + 50);
}

export type BudgetEntryInput = {
  amountCents: number;
  category: BudgetCategoryName;
  excluded: boolean;
};

export type BudgetSummary = {
  shippedHours: number;
  zineHours: number;
  zineExtraCents: number;
  expectedIncomeCents: number;
  payoutBudgetCents: number;
  externalBudgetCents: number;
  savingsTargetCents: number;
  receivedIncomeCents: number;
  incomeOutstandingCents: number;
  fulfillmentSpentCents: number;
  externalSpentCents: number;
  finesCents: number;
  transfersOutCents: number;
  otherSpentCents: number;
  payoutsPaidCents: number;
  fulfillmentPendingCents: number;
  walletCents: number;
  payoutsCommittedCents: number;
  payoutHeadroomCents: number;
  externalHeadroomCents: number;
  projectedSavingsCents: number;
  payoutUsedRatio: number;
  externalUsedRatio: number;
};

function outflow(entries: BudgetEntryInput[], category: BudgetCategoryName): number {
  return -entries
    .filter((entry) => entry.category === category)
    .reduce((sum, entry) => sum + entry.amountCents, 0);
}

function ratio(used: number, budget: number): number {
  if (budget <= 0) return used > 0 ? 1 : 0;
  return used / budget;
}

export function creditsToCents(credits: number): number {
  return Math.round((credits * budgetRates.payoutPerHourCents) / CREDITS_PER_HOUR);
}

export function summarizeBudget(input: {
  shippedHours: number;
  zineHours?: number;
  entries: BudgetEntryInput[];
  fulfilledOrderCents: number;
  pendingOrderCents: number;
  walletCredits: number;
}): BudgetSummary {
  const hours = Number.isFinite(input.shippedHours) ? Math.max(0, input.shippedHours) : 0;
  const live = input.entries.filter((entry) => !entry.excluded);

  const expectedIncomeCents = Math.round(hours * budgetRates.incomePerHourCents);
  const zineHours = Number.isFinite(input.zineHours) ? Math.min(hours, Math.max(0, input.zineHours!)) : 0;
  const zineExtraCents = Math.round(zineHours * (zinePayoutPerHourCents - budgetRates.payoutPerHourCents));
  const payoutBudgetCents =
    Math.round((hours - zineHours) * budgetRates.payoutPerHourCents) +
    Math.round(zineHours * zinePayoutPerHourCents);
  const externalBudgetCents = Math.round(hours * budgetRates.externalPerHourCents);
  const savingsTargetCents = expectedIncomeCents - payoutBudgetCents - externalBudgetCents;

  const receivedIncomeCents = -outflow(live, "INCOME");
  const fulfillmentSpentCents = outflow(live, "FULFILLMENT");
  const externalSpentCents = outflow(live, "EXTERNAL");
  const finesCents = outflow(live, "FINE");
  const transfersOutCents = outflow(live, "TRANSFER");
  const otherSpentCents = outflow(live, "OTHER");

  // hcb card grants and fulfilled shop orders describe the same payouts, so take the larger
  const payoutsPaidCents = Math.max(fulfillmentSpentCents, input.fulfilledOrderCents);
  const walletCents = creditsToCents(Math.max(0, input.walletCredits));
  const payoutsCommittedCents = payoutsPaidCents + input.pendingOrderCents + walletCents;
  const payoutHeadroomCents = payoutBudgetCents - payoutsCommittedCents;
  const externalHeadroomCents = externalBudgetCents - externalSpentCents;

  // unused payout and external budget stays earmarked, so only overspend and fines eat savings
  const projectedSavingsCents =
    savingsTargetCents -
    finesCents -
    otherSpentCents -
    Math.max(0, -payoutHeadroomCents) -
    Math.max(0, -externalHeadroomCents);

  return {
    shippedHours: hours,
    zineHours,
    zineExtraCents,
    expectedIncomeCents,
    payoutBudgetCents,
    externalBudgetCents,
    savingsTargetCents,
    receivedIncomeCents,
    incomeOutstandingCents: Math.max(0, expectedIncomeCents - receivedIncomeCents),
    fulfillmentSpentCents,
    externalSpentCents,
    finesCents,
    transfersOutCents,
    otherSpentCents,
    payoutsPaidCents,
    fulfillmentPendingCents: input.pendingOrderCents,
    walletCents,
    payoutsCommittedCents,
    payoutHeadroomCents,
    externalHeadroomCents,
    projectedSavingsCents,
    payoutUsedRatio: ratio(payoutsCommittedCents, payoutBudgetCents),
    externalUsedRatio: ratio(externalSpentCents, externalBudgetCents),
  };
}

export function formatPercent(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0%";
  if (value < 0.01) return "<1%";
  return `${Math.round(value * 100)}%`;
}

export function weekStart(date: Date): string {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const offset = (day.getUTCDay() + 6) % 7;
  day.setUTCDate(day.getUTCDate() - offset);
  return day.toISOString().slice(0, 10);
}

export function weeklyFlow(
  entries: Array<BudgetEntryInput & { occurredOn: Date }>,
): Array<{ week: string; inCents: number; outCents: number }> {
  const byWeek = new Map<string, { inCents: number; outCents: number }>();
  for (const entry of entries) {
    if (entry.excluded || entry.category === "TRANSFER") continue;
    const week = weekStart(entry.occurredOn);
    const bucket = byWeek.get(week) ?? { inCents: 0, outCents: 0 };
    if (entry.amountCents >= 0) bucket.inCents += entry.amountCents;
    else bucket.outCents -= entry.amountCents;
    byWeek.set(week, bucket);
  }
  return [...byWeek.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([week, bucket]) => ({ week, ...bucket }));
}

export function parseDollarsToCents(value: string): number | null {
  const cleaned = value.replace(/[$,\s]/g, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const cents = Math.round(Number(cleaned) * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

export function formatCents(cents: number, { sign = false } = {}): string {
  const formatted = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(Math.abs(cents) / 100);
  if (cents < 0) return `-${formatted}`;
  return sign && cents > 0 ? `+${formatted}` : formatted;
}
