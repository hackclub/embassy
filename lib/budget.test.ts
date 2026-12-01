import { describe, expect, it } from "bun:test";
import {
  categorizeHcbTransaction,
  formatCents,
  formatPercent,
  isOverpaidOrder,
  orderValueCents,
  parseDollarsToCents,
  savingsPerHourCents,
  summarizeBudget,
  weekStart,
  weeklyFlow,
} from "./budget";

describe("categorizeHcbTransaction", () => {
  it("files card grants as fulfillment, refunds included", () => {
    expect(categorizeHcbTransaction({ type: "card_grant", memo: "Grant to Andika", amountCents: -500 })).toBe("FULFILLMENT");
    expect(categorizeHcbTransaction({ type: "card_grant", memo: "Grant to Andika", amountCents: 500 })).toBe("FULFILLMENT");
  });

  it("treats money in as income and outgoing transfers as transfers", () => {
    expect(categorizeHcbTransaction({ type: "transfer", memo: "Transfer from Payouts Clearinghouse", amountCents: 27115 })).toBe("INCOME");
    expect(categorizeHcbTransaction({ type: "transfer", memo: "Transfer to YSWS - Budget", amountCents: -10000 })).toBe("TRANSFER");
  });

  it("spots fines before anything else except card grants", () => {
    expect(categorizeHcbTransaction({ type: "transfer", memo: "Fine for late receipts", amountCents: -2500 })).toBe("FINE");
    expect(categorizeHcbTransaction({ type: "card_charge", memo: "Penalty fee", amountCents: -100 })).toBe("FINE");
  });

  it("defaults other spending to external", () => {
    expect(categorizeHcbTransaction({ type: "card_charge", memo: "Stickers", amountCents: -4200 })).toBe("EXTERNAL");
  });
});

describe("orderValueCents", () => {
  it("values credits at $4.50 per hour (10 credits)", () => {
    expect(orderValueCents({ creditsSpent: 10, quantity: 1, grantAmountCents: null })).toBe(450);
    expect(orderValueCents({ creditsSpent: 35, quantity: 1, grantAmountCents: null })).toBe(1575);
  });

  it("uses the grant amount for card grants, per unit", () => {
    expect(orderValueCents({ creditsSpent: 999, quantity: 2, grantAmountCents: 1000 })).toBe(2000);
  });

  it("falls back to credits when the grant amount is zero", () => {
    expect(orderValueCents({ creditsSpent: 20, quantity: 1, grantAmountCents: 0 })).toBe(900);
  });
});

describe("orderValueCents precedence", () => {
  const base = { creditsSpent: 20, quantity: 2, grantAmountCents: 1000 };

  it("prefers the actual cost over everything", () => {
    expect(
      orderValueCents({ ...base, actualCostCents: 700, fallbackGrantCents: 900, itemCostCents: 300 }),
    ).toBe(700);
  });

  it("uses the fallback grant total next", () => {
    expect(orderValueCents({ ...base, fallbackGrantCents: 900, itemCostCents: 300 })).toBe(900);
  });

  it("uses the item grant before the internal cost", () => {
    expect(orderValueCents({ ...base, itemCostCents: 300 })).toBe(2000);
  });

  it("multiplies the internal cost by quantity when there is no grant", () => {
    expect(orderValueCents({ ...base, grantAmountCents: null, itemCostCents: 300 })).toBe(600);
  });

  it("falls back to stamps when no cost is known", () => {
    expect(orderValueCents({ ...base, grantAmountCents: null, itemCostCents: null })).toBe(900);
  });

  it("keeps a zero actual cost", () => {
    expect(orderValueCents({ ...base, actualCostCents: 0 })).toBe(0);
  });
});

describe("isOverpaidOrder", () => {
  it("flags an order paid far above list price", () => {
    expect(isOverpaidOrder({ creditsSpent: 9999, quantity: 1, listPrice: 70 })).toBe(true);
  });

  it("tolerates price changes since the order was placed", () => {
    expect(isOverpaidOrder({ creditsSpent: 70, quantity: 1, listPrice: 44 })).toBe(false);
    expect(isOverpaidOrder({ creditsSpent: 46, quantity: 2, listPrice: 23 })).toBe(false);
    expect(isOverpaidOrder({ creditsSpent: 12, quantity: 1, listPrice: 5 })).toBe(false);
  });
});

describe("summarizeBudget", () => {
  const base = { fulfilledOrderCents: 0, pendingOrderCents: 0, walletCredits: 0 };

  it("splits $8.50 per shipped hour into payouts, external and savings", () => {
    const summary = summarizeBudget({ ...base, shippedHours: 100, entries: [] });
    expect(summary.expectedIncomeCents).toBe(85000);
    expect(summary.payoutBudgetCents).toBe(45000);
    expect(summary.externalBudgetCents).toBe(5000);
    expect(summary.savingsTargetCents).toBe(35000);
    expect(savingsPerHourCents).toBe(350);
    expect(summary.projectedSavingsCents).toBe(35000);
  });

  it("ignores excluded entries", () => {
    const summary = summarizeBudget({
      ...base,
      shippedHours: 10,
      entries: [
        { amountCents: -1000, category: "EXTERNAL", excluded: true },
        { amountCents: -200, category: "EXTERNAL", excluded: false },
      ],
    });
    expect(summary.externalSpentCents).toBe(200);
    expect(summary.externalHeadroomCents).toBe(300);
  });

  it("does not double count card grants against fulfilled shop orders", () => {
    const summary = summarizeBudget({
      shippedHours: 10,
      fulfilledOrderCents: 3000,
      pendingOrderCents: 500,
      walletCredits: 0,
      entries: [{ amountCents: -2000, category: "FULFILLMENT", excluded: false }],
    });
    expect(summary.payoutsPaidCents).toBe(3000);
    expect(summary.payoutsCommittedCents).toBe(3500);
    expect(summary.payoutHeadroomCents).toBe(1000);
  });

  it("counts unspent credits in wallets as owed payouts", () => {
    const summary = summarizeBudget({ ...base, shippedHours: 10, walletCredits: 50, entries: [] });
    expect(summary.walletCents).toBe(2250);
    expect(summary.payoutsCommittedCents).toBe(2250);
    expect(summary.payoutHeadroomCents).toBe(2250);
  });

  it("keeps unused payout budget earmarked instead of calling it savings", () => {
    const summary = summarizeBudget({ ...base, shippedHours: 100, fulfilledOrderCents: 100, entries: [] });
    expect(summary.projectedSavingsCents).toBe(summary.savingsTargetCents);
  });

  it("takes payout and external overspend out of savings", () => {
    const summary = summarizeBudget({
      shippedHours: 10,
      fulfilledOrderCents: 5000,
      pendingOrderCents: 0,
      walletCredits: 0,
      entries: [{ amountCents: -800, category: "EXTERNAL", excluded: false }],
    });
    expect(summary.payoutHeadroomCents).toBe(-500);
    expect(summary.externalHeadroomCents).toBe(-300);
    expect(summary.projectedSavingsCents).toBe(3500 - 500 - 300);
  });

  it("reports income still to arrive", () => {
    const summary = summarizeBudget({
      ...base,
      shippedHours: 10,
      entries: [{ amountCents: 6000, category: "INCOME", excluded: false }],
    });
    expect(summary.incomeOutstandingCents).toBe(2500);
  });

  it("subtracts fines and uncategorized spend from savings but not transfers", () => {
    const summary = summarizeBudget({
      ...base,
      shippedHours: 10,
      entries: [
        { amountCents: -1000, category: "FINE", excluded: false },
        { amountCents: -300, category: "OTHER", excluded: false },
        { amountCents: -5000, category: "TRANSFER", excluded: false },
        { amountCents: 8500, category: "INCOME", excluded: false },
      ],
    });
    expect(summary.finesCents).toBe(1000);
    expect(summary.transfersOutCents).toBe(5000);
    expect(summary.receivedIncomeCents).toBe(8500);
    expect(summary.projectedSavingsCents).toBe(3500 - 1000 - 300);
  });

  it("reports going over budget as negative headroom and ratio above one", () => {
    const summary = summarizeBudget({ ...base, shippedHours: 1, fulfilledOrderCents: 900, entries: [] });
    expect(summary.payoutHeadroomCents).toBe(-450);
    expect(summary.payoutUsedRatio).toBe(2);
  });

  it("treats bad hour counts as zero", () => {
    expect(summarizeBudget({ ...base, shippedHours: Number.NaN, entries: [] }).expectedIncomeCents).toBe(0);
    expect(summarizeBudget({ ...base, shippedHours: -5, entries: [] }).expectedIncomeCents).toBe(0);
  });
});

describe("weeklyFlow", () => {
  it("starts weeks on monday in utc", () => {
    expect(weekStart(new Date("2026-11-04T00:00:00Z"))).toBe("2026-11-02");
    expect(weekStart(new Date("2026-11-08T23:00:00Z"))).toBe("2026-11-02");
    expect(weekStart(new Date("2026-11-09T00:00:00Z"))).toBe("2026-11-09");
  });

  it("buckets in and out and skips transfers and excluded rows", () => {
    const flow = weeklyFlow([
      { amountCents: 1000, category: "INCOME", excluded: false, occurredOn: new Date("2026-11-03T00:00:00Z") },
      { amountCents: -400, category: "FULFILLMENT", excluded: false, occurredOn: new Date("2026-11-04T00:00:00Z") },
      { amountCents: -9999, category: "TRANSFER", excluded: false, occurredOn: new Date("2026-11-04T00:00:00Z") },
      { amountCents: -7777, category: "EXTERNAL", excluded: true, occurredOn: new Date("2026-11-04T00:00:00Z") },
      { amountCents: -100, category: "EXTERNAL", excluded: false, occurredOn: new Date("2026-10-27T00:00:00Z") },
    ]);
    expect(flow).toEqual([
      { week: "2026-10-26", inCents: 0, outCents: 100 },
      { week: "2026-11-02", inCents: 1000, outCents: 400 },
    ]);
  });
});

describe("money parsing and formatting", () => {
  it("parses dollar strings into cents", () => {
    expect(parseDollarsToCents("12.5")).toBe(1250);
    expect(parseDollarsToCents("$1,234.56")).toBe(123456);
    expect(parseDollarsToCents("0.1")).toBe(10);
  });

  it("rejects anything that is not a plain amount", () => {
    expect(parseDollarsToCents("12.345")).toBeNull();
    expect(parseDollarsToCents("abc")).toBeNull();
    expect(parseDollarsToCents("")).toBeNull();
  });

  it("never rounds a small share down to zero percent", () => {
    expect(formatPercent(0.0046)).toBe("<1%");
    expect(formatPercent(0)).toBe("0%");
    expect(formatPercent(2.42)).toBe("242%");
  });

  it("formats cents with an optional sign", () => {
    expect(formatCents(123456)).toBe("$1,234.56");
    expect(formatCents(-500)).toBe("-$5.00");
    expect(formatCents(500, { sign: true })).toBe("+$5.00");
  });
});

describe("summarizeBudget with zine hours", () => {
  const input = { entries: [], fulfilledOrderCents: 0, pendingOrderCents: 0, walletCredits: 0 };

  it("budgets zine hours at the higher payout and reports the extra", () => {
    const summary = summarizeBudget({ ...input, shippedHours: 100, zineHours: 40 });
    expect(summary.payoutBudgetCents).toBe(60 * 450 + 40 * 495);
    expect(summary.zineHours).toBe(40);
    expect(summary.zineExtraCents).toBe(40 * 45);
  });

  it("matches the old budget when there are no zine hours", () => {
    const plain = summarizeBudget({ ...input, shippedHours: 100 });
    expect(plain.payoutBudgetCents).toBe(45000);
    expect(plain.zineExtraCents).toBe(0);
  });

  it("never counts more zine hours than shipped hours", () => {
    const summary = summarizeBudget({ ...input, shippedHours: 10, zineHours: 25 });
    expect(summary.zineHours).toBe(10);
    expect(summary.payoutBudgetCents).toBe(4950);
  });
});
