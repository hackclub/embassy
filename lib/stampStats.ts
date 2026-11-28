import { CREDITS_PER_HOUR, zineCreditsPerHour } from "@/lib/constants";
import { creditsToCents } from "@/lib/budget";

export type StampLedgerInput = {
  earned: number;
  adjusted: number;
  refunded: number;
  spentOnShop: number;
  spentElsewhere: number;
  spentOnRemovedOrders: number;
  walletTotal: number;
  shippedHours: number;
  zineHours?: number;
};

export type StampSummary = {
  issued: number;
  earned: number;
  adjusted: number;
  refunded: number;
  spentOnShop: number;
  spentElsewhere: number;
  spentNet: number;
  inWallets: number;
  ledgerBalance: number;
  ledgerDrift: number;
  expectedFromHours: number;
  issuanceDrift: number;
  spentShare: number;
  issuedValueCents: number;
  walletValueCents: number;
};

export function summarizeStamps(input: StampLedgerInput): StampSummary {
  // adjustments are mostly clawbacks of bad awards, so they net out of what was given
  const issued = Math.max(0, input.earned + input.adjusted);
  const rawSpent = input.spentOnShop + input.spentElsewhere - input.refunded;
  const spentOnShop = Math.max(0, input.spentOnShop - input.spentOnRemovedOrders);
  const spentNet = Math.max(0, rawSpent - input.spentOnRemovedOrders);
  const ledgerBalance = input.earned + input.adjusted - rawSpent;
  const shippedHours = Math.max(0, input.shippedHours);
  const zineHours = Math.min(shippedHours, Math.max(0, input.zineHours ?? 0));
  const expectedFromHours = Math.round(
    (shippedHours - zineHours) * CREDITS_PER_HOUR + zineHours * zineCreditsPerHour,
  );
  return {
    issued,
    earned: input.earned,
    adjusted: input.adjusted,
    refunded: input.refunded,
    spentOnShop,
    spentElsewhere: input.spentElsewhere,
    spentNet,
    inWallets: input.walletTotal,
    ledgerBalance,
    ledgerDrift: input.walletTotal - ledgerBalance,
    expectedFromHours,
    issuanceDrift: issued - expectedFromHours,
    spentShare: issued > 0 ? spentNet / issued : 0,
    issuedValueCents: creditsToCents(issued),
    walletValueCents: creditsToCents(input.walletTotal),
  };
}

export function lowStock(stock: number | null, threshold = 3): "out" | "low" | null {
  if (stock === null || stock < 0) return null;
  if (stock === 0) return "out";
  return stock <= threshold ? "low" : null;
}
