import { describe, expect, it } from "bun:test";
import { lowStock, summarizeStamps } from "./stampStats";

const base = {
  earned: 1000,
  adjusted: 0,
  refunded: 0,
  spentOnShop: 0,
  spentElsewhere: 0,
  spentOnRemovedOrders: 0,
  walletTotal: 1000,
  shippedHours: 100,
};

describe("summarizeStamps", () => {
  it("counts only review-earned stamps as given out", () => {
    const summary = summarizeStamps({ ...base, adjusted: 9000, walletTotal: 10000 });
    expect(summary.issued).toBe(1000);
    expect(summary.adjusted).toBe(9000);
    expect(summary.issuedValueCents).toBe(45000);
    expect(summary.ledgerDrift).toBe(0);
  });

  it("drops stamps spent on removed orders from spending but not from the ledger check", () => {
    const summary = summarizeStamps({
      ...base,
      adjusted: 9999,
      spentOnShop: 10299,
      spentOnRemovedOrders: 9999,
      walletTotal: 700,
    });
    expect(summary.spentOnShop).toBe(300);
    expect(summary.spentNet).toBe(300);
    expect(summary.spentShare).toBe(0.3);
    expect(summary.ledgerDrift).toBe(0);
  });

  it("nets refunds out of spending", () => {
    const summary = summarizeStamps({ ...base, spentOnShop: 300, spentElsewhere: 30, refunded: 100, walletTotal: 770 });
    expect(summary.spentNet).toBe(230);
    expect(summary.spentShare).toBe(0.23);
    expect(summary.ledgerBalance).toBe(770);
    expect(summary.ledgerDrift).toBe(0);
  });

  it("flags wallets that disagree with the ledger", () => {
    expect(summarizeStamps({ ...base, spentOnShop: 100, walletTotal: 950 }).ledgerDrift).toBe(50);
  });

  it("compares stamps given out with ten per shipped hour", () => {
    expect(summarizeStamps(base).issuanceDrift).toBe(0);
    expect(summarizeStamps({ ...base, shippedHours: 90 }).issuanceDrift).toBe(100);
    expect(summarizeStamps({ ...base, shippedHours: 108.13 }).expectedFromHours).toBe(1081);
  });

  it("handles an empty ledger", () => {
    const summary = summarizeStamps({ ...base, earned: 0, walletTotal: 0, shippedHours: 0 });
    expect(summary.spentShare).toBe(0);
    expect(summary.issuanceDrift).toBe(0);
  });
});

describe("lowStock", () => {
  it("ignores unlimited stock", () => {
    expect(lowStock(null)).toBeNull();
    expect(lowStock(-1)).toBeNull();
  });

  it("marks sold out and low items", () => {
    expect(lowStock(0)).toBe("out");
    expect(lowStock(3)).toBe("low");
    expect(lowStock(4)).toBeNull();
  });
});
