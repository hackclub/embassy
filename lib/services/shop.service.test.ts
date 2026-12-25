import { beforeEach, describe, expect, mock, test } from "bun:test";

mock.module("@/lib/prisma", () => ({ prisma: {} }));
mock.module("@/lib/audit", () => ({ auditLog: async () => undefined }));

let makerRegion: string | null = null;
mock.module("./shop-pricing.service", () => ({
  loadMakerRegion: async () => makerRegion,
}));

const spendCredits = mock<(params: { amount: number }) => Promise<number>>(async () => 0);
mock.module("./credits.service", () => ({ spendCredits }));

const { buyItemInTx } = await import("./shop.service");

let regionPrices: {
  region: string;
  price: number | null;
  hidden: boolean;
  costCents?: number | null;
}[] = [];
const createOrder = mock(async (args: { data: Record<string, unknown> }) => ({
  id: "order-1",
  ...args.data,
}));

let openLocks = 0;
const fakeTx = {
  $executeRaw: async () => 0,
  communityGoal: { count: async () => openLocks },
  shopItem: {
    findUnique: async () => ({
      id: "item-1",
      name: "Yubikey",
      isActive: true,
      price: 60,
      costCents: 2700,
      stock: null,
      maxPerUser: -1,
      regionPrices,
    }),
    updateMany: async () => ({ count: 1 }),
  },
  user: { findUnique: async () => ({ creditsBalance: 100 }) },
  shopOrder: { create: createOrder, aggregate: async () => ({ _sum: { quantity: 0 } }) },
} as unknown as Parameters<typeof buyItemInTx>[0];

beforeEach(() => {
  makerRegion = "in";
  openLocks = 0;
  regionPrices = [
    { region: "in", price: 45, hidden: false, costCents: 1900 },
    { region: "us", price: null, hidden: true },
  ];
  createOrder.mockClear();
  spendCredits.mockClear();
});

describe("buyItemInTx regional pricing", () => {
  test("refuses when the maker has no country on file", async () => {
    makerRegion = null;
    await expect(buyItemInTx(fakeTx, "user-1", "item-1")).rejects.toMatchObject({
      code: "no_region",
      message: "Fetch your address from Hack Club Auth to see prices.",
    });
    expect(createOrder).not.toHaveBeenCalled();
  });

  test("refuses an item hidden in the maker's region", async () => {
    makerRegion = "us";
    await expect(buyItemInTx(fakeTx, "user-1", "item-1")).rejects.toMatchObject({
      code: "hidden_in_region",
    });
    expect(spendCredits).not.toHaveBeenCalled();
  });

  test("charges and records the regional price", async () => {
    const result = await buyItemInTx(fakeTx, "user-1", "item-1", 2);
    expect(result.creditsSpent).toBe(90);
    expect(createOrder.mock.calls[0]?.[0].data.creditsSpent).toBe(90);
    expect(spendCredits.mock.calls[0]?.[0]).toMatchObject({ amount: 90 });
  });

  test("charges the base price where there is no override", async () => {
    makerRegion = "gb";
    const result = await buyItemInTx(fakeTx, "user-1", "item-1");
    expect(result.creditsSpent).toBe(60);
  });
});

describe("buyItemInTx community goal lock", () => {
  test("refuses an item that a goal has locked", async () => {
    openLocks = 1;
    await expect(buyItemInTx(fakeTx, "user-1", "item-1")).rejects.toMatchObject({
      code: "locked",
    });
    expect(createOrder).not.toHaveBeenCalled();
    expect(spendCredits).not.toHaveBeenCalled();
  });
});

describe("buyItemInTx order snapshot", () => {
  test("stores the maker's region and that region's unit cost", async () => {
    await buyItemInTx(fakeTx, "user-1", "item-1");
    expect(createOrder.mock.calls[0]?.[0].data).toMatchObject({
      region: "in",
      unitCostCents: 1900,
    });
  });

  test("falls back to the item's cost where the region has no cost", async () => {
    makerRegion = "gb";
    await buyItemInTx(fakeTx, "user-1", "item-1");
    expect(createOrder.mock.calls[0]?.[0].data).toMatchObject({
      region: "gb",
      unitCostCents: 2700,
    });
  });
});

describe("buyItemInTx price seen by the maker", () => {
  const buy = (expected?: number) =>
    buyItemInTx(fakeTx, "user-1", "item-1", 1, undefined, null, expected);

  test("charges nothing when the price went up since the page loaded", async () => {
    await expect(buy(40)).rejects.toMatchObject({ code: "price_changed" });
    expect(createOrder).not.toHaveBeenCalled();
    expect(spendCredits).not.toHaveBeenCalled();
  });

  test("charges the current price when it is the same or lower", async () => {
    expect((await buy(45)).creditsSpent).toBe(45);
    expect((await buy(50)).creditsSpent).toBe(45);
  });
});
