import { describe, expect, it, mock } from "bun:test";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

const overview = {
  state: {
    id: "default",
    hcbSyncedAt: new Date("2026-11-17T12:00:00Z"),
    hcbBalanceCents: 123_45,
    hcbTotalRaisedCents: 500_00,
    hcbError: null,
    airtableHours: 40,
    airtableRecords: 8,
    airtableSyncedAt: new Date("2026-11-17T13:00:00Z"),
    airtableError: null,
    updatedAt: new Date("2026-11-17T13:00:00Z"),
  },
  entries: [
    {
      id: "e1",
      source: "HCB",
      hcbTransactionId: "txn_1",
      amountCents: -20_00,
      memo: "Card grant",
      category: "FULFILLMENT",
      categoryLocked: false,
      occurredOn: day("2026-11-16"),
      pending: false,
      receiptMissing: true,
      hcbUrl: "https://hcb.hackclub.com/hcb/txn_1",
      note: null,
      createdById: null,
      excludedAt: null,
      excludedById: null,
      excludeReason: null,
      createdAt: day("2026-11-16"),
      updatedAt: day("2026-11-16"),
    },
    {
      id: "e2",
      source: "MANUAL",
      hcbTransactionId: null,
      amountCents: -5_00,
      memo: "Stickers",
      category: "OTHER",
      categoryLocked: true,
      occurredOn: day("2026-11-10"),
      pending: false,
      receiptMissing: false,
      hcbUrl: null,
      note: "printed twice",
      createdById: "user_creator",
      excludedAt: new Date("2026-11-11T09:00:00Z"),
      excludedById: "user_excluder",
      excludeReason: "duplicate",
      createdAt: day("2026-11-10"),
      updatedAt: day("2026-11-11"),
    },
  ],
  orderRows: [
    {
      id: "o1",
      status: "FULFILLED",
      itemName: "Sticker pack",
      who: "Jane Maker",
      quantity: 1,
      valueCents: 9_00,
      stampsSpent: 20,
      listPrice: 5,
      overpaid: true,
      occurredOn: "2026-11-15T00:00:00.000Z",
      excluded: false,
      excludeReason: null,
    },
  ],
  summary: {
    shippedHours: 40,
    zineHours: 4,
    zineExtraCents: 180,
    expectedIncomeCents: 340_00,
    payoutBudgetCents: 180_00,
    externalBudgetCents: 20_00,
    savingsTargetCents: 140_00,
    receivedIncomeCents: 0,
    incomeOutstandingCents: 340_00,
    fulfillmentSpentCents: 20_00,
    externalSpentCents: 0,
    finesCents: 0,
    transfersOutCents: 0,
    otherSpentCents: 0,
    payoutsPaidCents: 20_00,
    fulfillmentPendingCents: 0,
    walletCents: 0,
    payoutsCommittedCents: 20_00,
    payoutHeadroomCents: 160_00,
    externalHeadroomCents: 20_00,
    projectedSavingsCents: 140_00,
    payoutUsedRatio: 20 / 180,
    externalUsedRatio: 0,
  },
  database: { hours: 30, submissions: 6, zineHours: 4, zineSubmissions: 1 },
  walletCredits: 12,
  walletHolders: 3,
};

const stampHours: number[] = [];
const stampZineHours: number[] = [];
const realBudget = await import("@/lib/services/budget.service");
mock.module("@/lib/services/budget.service", () => ({ ...realBudget, loadBudgetOverview: async () => overview }));
const realStamps = await import("@/lib/services/budgetStamps.service");
mock.module("@/lib/services/budgetStamps.service", () => ({
  ...realStamps,
  loadStampOverview: async (hours: number, zineHours = 0) => {
    stampHours.push(hours);
    stampZineHours.push(zineHours);
    return { stamps: { issued: 1 }, people: { participants: 2 }, shop: { items: [] } };
  },
}));
const realHcb = await import("@/lib/hcb");
mock.module("@/lib/hcb", () => ({
  ...realHcb,
  hcbOrgSlug: () => "embassy",
  hcbOrgUrl: () => "https://hcb.hackclub.com/embassy",
}));

const { loadBudgetFeed } = await import("./budgetFeed.service");

describe("loadBudgetFeed", () => {
  it("carries the stored hcb state without calling hcb", async () => {
    const feed = await loadBudgetFeed();
    expect(feed.name).toBe("Embassy");
    expect(feed.hcb).toEqual({
      connected: true,
      org_slug: "embassy",
      org_url: "https://hcb.hackclub.com/embassy",
      balance_cents: 123_45,
      total_raised_cents: 500_00,
      synced_at: "2026-11-17T12:00:00.000Z",
      error: null,
    });
  });

  it("gives the full rates and the hours source the page chose", async () => {
    const feed = await loadBudgetFeed();
    expect(feed.rates).toMatchObject({
      payout_per_hour_cents: 450,
      income_per_hour_cents: 850,
      external_per_hour_cents: 50,
      savings_per_hour_cents: 350,
      zine_credits_per_hour: 11,
      zine_payout_per_hour_cents: 495,
    });
    expect(feed.hours).toMatchObject({ source: "unified", hours: 40, projects: 8, airtable_hours: 40 });
    expect(feed.shipped).toEqual({ hours: 30, submissions: 6, zineHours: 4, zineSubmissions: 1 });
    expect(feed.summary).toMatchObject({ zine_hours: 4, zine_extra_cents: 180 });
    expect(stampZineHours.at(-1)).toBe(4);
    expect(feed.summary.payout_budget_cents).toBe(180_00);
    expect(stampHours.at(-1)).toBe(30);
  });

  it("lists every entry with its source, lock and exclusion", async () => {
    const feed = await loadBudgetFeed();
    expect(feed.entries).toEqual([
      {
        id: "e1",
        source: "hcb",
        occurred_on: "2026-11-16",
        memo: "Card grant",
        note: null,
        amount_cents: -20_00,
        category: "FULFILLMENT",
        category_locked: false,
        pending: false,
        receipt_missing: true,
        hcb_url: "https://hcb.hackclub.com/hcb/txn_1",
        excluded: false,
        excluded_at: null,
        exclude_reason: null,
      },
      {
        id: "e2",
        source: "manual",
        occurred_on: "2026-11-10",
        memo: "Stickers",
        note: "printed twice",
        amount_cents: -5_00,
        category: "OTHER",
        category_locked: true,
        pending: false,
        receipt_missing: false,
        hcb_url: null,
        excluded: true,
        excluded_at: "2026-11-11T09:00:00.000Z",
        exclude_reason: "duplicate",
      },
    ]);
    expect(feed.flow).toEqual([{ week: "2026-11-16", in_cents: 0, out_cents: 20_00 }]);
    expect(feed.attention).toEqual({ missing_receipts: 1, uncategorized: 0, overpaid_orders: 1, overpaid_cents: 9_00 });
  });

  it("keeps the order fields thesis already reads", async () => {
    const feed = await loadBudgetFeed();
    expect(feed.orders[0]).toEqual({
      id: "o1",
      status: "FULFILLED",
      item: "Sticker pack",
      quantity: 1,
      value_cents: 9_00,
      stamps: 20,
      list_price: 5,
      overpaid: true,
      occurred_on: "2026-11-15T00:00:00.000Z",
      excluded: false,
      exclude_reason: null,
    });
    expect(feed.wallets).toEqual({ credits: 12, holders: 3 });
  });

  it("matches the shape thesis reads from the feed", async () => {
    const feed = await loadBudgetFeed();
    const whitelist = [
      "name", "rates", "shipped", "hours", "hcb", "entries",
      "wallets", "orders", "stamps", "people", "shop",
    ];
    for (const key of whitelist) expect(key in feed, `missing ${key}`).toBe(true);

    expect(feed.name).toBe("Embassy");
    for (const rate of [
      "payout_per_hour_cents", "credits_per_hour", "income_per_hour_cents",
      "external_per_hour_cents", "savings_per_hour_cents",
    ] as const) {
      expect(typeof feed.rates[rate], `rate ${rate}`).toBe("number");
    }
    expect(typeof feed.hours.hours).toBe("number");
    expect(feed.hcb.org_slug).toMatch(/^[a-z0-9-]{1,80}$/);
    expect(Number.isInteger(feed.wallets.credits)).toBe(true);

    const categories = ["INCOME", "FULFILLMENT", "EXTERNAL", "FINE", "TRANSFER", "OTHER"];
    for (const entry of feed.entries) {
      expect(typeof entry.id).toBe("string");
      expect(Number.isInteger(entry.amount_cents)).toBe(true);
      expect(entry.occurred_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(categories).toContain(entry.category);
    }
    for (const order of feed.orders) {
      expect(typeof order.id).toBe("string");
      expect(["PENDING", "FULFILLED"]).toContain(order.status);
      expect(Number.isInteger(order.value_cents)).toBe(true);
    }
  });

  it("lets no person or user id out", async () => {
    const text = JSON.stringify(await loadBudgetFeed());
    for (const leak of ["Jane Maker", "user_creator", "user_excluder", "createdById", "excludedById", "who", "email"]) {
      expect(text).not.toContain(leak);
    }
  });
});
