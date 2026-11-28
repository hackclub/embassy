import { CREDITS_PER_HOUR, zineCreditsPerHour } from "@/lib/constants";
import { hcbOrgSlug, hcbOrgUrl } from "@/lib/hcb";
import {
  budgetRates,
  savingsPerHourCents,
  zinePayoutPerHourCents,
  weeklyFlow,
  type BudgetCategoryName,
  type BudgetSummary,
} from "@/lib/budget";
import { loadBudgetOverview } from "./budget.service";
import { loadStampOverview } from "./budgetStamps.service";

function snakeSummary(summary: BudgetSummary) {
  return {
    shipped_hours: summary.shippedHours,
    expected_income_cents: summary.expectedIncomeCents,
    payout_budget_cents: summary.payoutBudgetCents,
    external_budget_cents: summary.externalBudgetCents,
    savings_target_cents: summary.savingsTargetCents,
    received_income_cents: summary.receivedIncomeCents,
    income_outstanding_cents: summary.incomeOutstandingCents,
    fulfillment_spent_cents: summary.fulfillmentSpentCents,
    external_spent_cents: summary.externalSpentCents,
    fines_cents: summary.finesCents,
    transfers_out_cents: summary.transfersOutCents,
    other_spent_cents: summary.otherSpentCents,
    payouts_paid_cents: summary.payoutsPaidCents,
    fulfillment_pending_cents: summary.fulfillmentPendingCents,
    wallet_cents: summary.walletCents,
    payouts_committed_cents: summary.payoutsCommittedCents,
    payout_headroom_cents: summary.payoutHeadroomCents,
    external_headroom_cents: summary.externalHeadroomCents,
    projected_savings_cents: summary.projectedSavingsCents,
    payout_used_ratio: summary.payoutUsedRatio,
    external_used_ratio: summary.externalUsedRatio,
    zine_hours: summary.zineHours,
    zine_extra_cents: summary.zineExtraCents,
  };
}

// what another tool (thesis) needs to rebuild the budget page; no names, emails or user ids leave
export async function loadBudgetFeed() {
  const overview = await loadBudgetOverview();
  const { state, database, summary } = overview;
  const stampOverview = await loadStampOverview(database.hours, database.zineHours);

  const slug = hcbOrgSlug();
  const fromUnified = state?.airtableHours != null;

  // createdById and excludedById are user ids, so they stay behind
  const entries = overview.entries.map((entry) => ({
    id: entry.id,
    source: entry.source === "HCB" ? ("hcb" as const) : ("manual" as const),
    occurred_on: entry.occurredOn.toISOString().slice(0, 10),
    memo: entry.memo,
    note: entry.note,
    amount_cents: entry.amountCents,
    category: entry.category as BudgetCategoryName,
    category_locked: entry.categoryLocked,
    pending: entry.pending,
    receipt_missing: entry.receiptMissing,
    hcb_url: entry.hcbUrl,
    excluded: entry.excludedAt !== null,
    excluded_at: entry.excludedAt?.toISOString() ?? null,
    exclude_reason: entry.excludeReason,
  }));

  const liveEntries = entries.filter((entry) => !entry.excluded);
  const overpaid = overview.orderRows.filter((order) => order.overpaid && !order.excluded);

  return {
    name: "Embassy",
    rates: {
      payout_per_hour_cents: budgetRates.payoutPerHourCents,
      credits_per_hour: CREDITS_PER_HOUR,
      income_per_hour_cents: budgetRates.incomePerHourCents,
      external_per_hour_cents: budgetRates.externalPerHourCents,
      savings_per_hour_cents: savingsPerHourCents,
      zine_credits_per_hour: zineCreditsPerHour,
      zine_payout_per_hour_cents: zinePayoutPerHourCents,
    },
    shipped: database,
    hours: {
      source: fromUnified ? ("unified" as const) : ("database" as const),
      hours: summary.shippedHours,
      projects: fromUnified ? (state?.airtableRecords ?? 0) : database.submissions,
      airtable_hours: state?.airtableHours ?? null,
      airtable_records: state?.airtableRecords ?? null,
      airtable_synced_at: state?.airtableSyncedAt?.toISOString() ?? null,
      airtable_error: state?.airtableError ?? null,
    },
    hcb: {
      connected: slug !== null,
      org_slug: slug,
      org_url: hcbOrgUrl(),
      balance_cents: slug !== null ? (state?.hcbBalanceCents ?? null) : null,
      total_raised_cents: state?.hcbTotalRaisedCents ?? null,
      synced_at: state?.hcbSyncedAt?.toISOString() ?? null,
      error: state?.hcbError ?? null,
    },
    summary: snakeSummary(summary),
    flow: weeklyFlow(
      overview.entries.map((entry) => ({
        amountCents: entry.amountCents,
        category: entry.category as BudgetCategoryName,
        excluded: entry.excludedAt !== null,
        occurredOn: entry.occurredOn,
      })),
    ).map((week) => ({ week: week.week, in_cents: week.inCents, out_cents: week.outCents })),
    attention: {
      missing_receipts: liveEntries.filter((entry) => entry.receipt_missing && entry.amount_cents < 0).length,
      uncategorized: liveEntries.filter((entry) => entry.category === "OTHER").length,
      overpaid_orders: overpaid.length,
      overpaid_cents: overpaid.reduce((sum, order) => sum + order.valueCents, 0),
    },
    entries,
    wallets: {
      credits: overview.walletCredits,
      holders: overview.walletHolders,
    },
    // orderRows also names who placed each order; only these fields leave
    orders: overview.orderRows.map((order) => ({
      id: order.id,
      status: order.status,
      item: order.itemName,
      quantity: order.quantity,
      value_cents: order.valueCents,
      stamps: order.stampsSpent,
      list_price: order.listPrice,
      overpaid: order.overpaid,
      occurred_on: order.occurredOn,
      excluded: order.excluded,
      exclude_reason: order.excludeReason,
    })),
    stamps: stampOverview.stamps,
    people: stampOverview.people,
    shop: stampOverview.shop,
  };
}

export type BudgetFeed = Awaited<ReturnType<typeof loadBudgetFeed>>;
