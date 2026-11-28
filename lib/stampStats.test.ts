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
  it("nets clawbacks out of stamps given out", () => {
    const summary = summarizeStamps({
      ...base,
      earned: 1356,
      adjusted: -296,
      walletTotal: 1060,
      shippedHours: 108.13,
    });
    expect(summary.issued).toBe(1060);
    expect(summary.earned).toBe(1356);
    expect(summary.issuedValueCents).toBe(47700);
    expect(summary.issuanceDrift).toBe(-21);
    expect(summary.ledgerDrift).toBe(0);
  });

  it("counts grants as given out", () => {
    const summary = summarizeStamps({ ...base, adjusted: 50, walletTotal: 1050 });
    expect(summary.issued).toBe(1050);
    expect(summary.issuanceDrift).toBe(50);
  });

  it("never reports a negative amount given out", () => {
    expect(summarizeStamps({ ...base, adjusted: -1500, walletTotal: -500 }).issued).toBe(0);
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
    expect(summary.spentShare).toBe(300 / 10999);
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

describe("summarizeStamps with zine hours", () => {
  it("expects 11 stamps for each zine hour", () => {
    const summary = summarizeStamps({ ...base, shippedHours: 100, zineHours: 40 });
    expect(summary.expectedFromHours).toBe(60 * 10 + 40 * 11);
  });
});
