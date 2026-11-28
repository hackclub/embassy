import { describe, expect, test } from "bun:test";
import {
  applyPriceChange,
  bulkPriceInputSchema,
  planItemPriceChange,
} from "./shop-bulk-pricing";
import type { PricedItem } from "./shop-bulk-pricing";

const sticker: PricedItem = {
  id: "item-1",
  name: "Sticker",
  price: 25,
  regionPrices: [
    { region: "in", price: 12, hidden: false },
    { region: "ca", price: null, hidden: true },
  ],
};

describe("applyPriceChange", () => {
  test("an absolute price wins over the current one", () => {
    expect(applyPriceChange(25, { price: 0 })).toBe(0);
    expect(applyPriceChange(25, { price: 40 })).toBe(40);
  });

  test("percentages round to whole credits", () => {
    expect(applyPriceChange(25, { percent: 10 })).toBe(28);
    expect(applyPriceChange(25, { percent: -10 })).toBe(23);
    expect(applyPriceChange(15, { percent: 10 })).toBe(17);
    expect(applyPriceChange(7, { percent: -50 })).toBe(4);
  });

  test("a full discount lands on zero, never below", () => {
    expect(applyPriceChange(25, { percent: -100 })).toBe(0);
  });
});

describe("planItemPriceChange", () => {
  test("a base change leaves regional rows alone", () => {
    const plan = planItemPriceChange(sticker, { id: "item-1", base: { percent: 20 } });

    expect(plan.changed).toBe(true);
    expect(plan.before.price).toBe(25);
    expect(plan.after.price).toBe(30);
    expect(plan.after.regionalPrices).toEqual(plan.before.regionalPrices);
  });

  test("a regional percent starts from the override and keeps hidden rows", () => {
    const plan = planItemPriceChange(sticker, {
      id: "item-1",
      regions: { in: { percent: 50 }, ca: { price: 20 } },
    });

    expect(plan.after.price).toBe(25);
    expect(plan.after.regionalPrices).toEqual([
      { region: "ca", price: 20, hidden: true },
      { region: "in", price: 18, hidden: false },
    ]);
  });

  test("a regional percent without an override starts from the base price", () => {
    const plan = planItemPriceChange(sticker, { id: "item-1", regions: { gb: { percent: -20 } } });

    expect(plan.after.regionalPrices).toContainEqual({ region: "gb", price: 20, hidden: false });
  });

  test("a regional price never drops to zero", () => {
    const plan = planItemPriceChange(sticker, {
      id: "item-1",
      regions: { in: { percent: -100 }, gb: { price: 0 } },
    });

    expect(plan.after.regionalPrices).toContainEqual({ region: "in", price: 1, hidden: false });
    expect(plan.after.regionalPrices).toContainEqual({ region: "gb", price: 1, hidden: false });
  });

  test("reports no change when the result equals the current prices", () => {
    const plan = planItemPriceChange(sticker, { id: "item-1", base: { price: 25 } });

    expect(plan.changed).toBe(false);
  });
});

describe("bulkPriceInputSchema", () => {
  const parse = (value: unknown) => bulkPriceInputSchema.safeParse(value).success;

  test("accepts base and regional changes", () => {
    expect(parse({ updates: [{ id: "a", base: { percent: -10 } }] })).toBe(true);
    expect(parse({ updates: [{ id: "a", regions: { in: { price: 5 } } }] })).toBe(true);
  });

  test("rejects negative prices, unknown regions and ambiguous changes", () => {
    expect(parse({ updates: [{ id: "a", base: { price: -1 } }] })).toBe(false);
    expect(parse({ updates: [{ id: "a", base: { percent: -101 } }] })).toBe(false);
    expect(parse({ updates: [{ id: "a", regions: { mars: { price: 1 } } }] })).toBe(false);
    expect(parse({ updates: [{ id: "a", base: { price: 1, percent: 5 } }] })).toBe(false);
    expect(parse({ updates: [{ id: "a", base: {} }] })).toBe(false);
    expect(parse({ updates: [{ id: "a" }] })).toBe(false);
    expect(parse({ updates: [] })).toBe(false);
  });

  test("dryRun defaults to false", () => {
    const parsed = bulkPriceInputSchema.parse({ updates: [{ id: "a", base: { price: 1 } }] });

    expect(parsed.dryRun).toBe(false);
  });
});
