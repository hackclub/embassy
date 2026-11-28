import { describe, expect, test } from "bun:test";
import { validateItemForm } from "./itemValidation";

function formWith(values: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(values)) formData.set(key, value);
  return formData;
}

describe("validateItemForm", () => {
  test("accepts a minimal item with blank stock and limit", () => {
    expect(
      validateItemForm(
        formWith({ name: "Sticker", price: "5", stock: "", maxPerUser: "" }),
      ),
    ).toEqual({});
  });

  test("flags a missing name and price", () => {
    const errors = validateItemForm(formWith({ name: " ", price: "" }));
    expect(errors.name).toBeDefined();
    expect(errors.price).toBeDefined();
  });

  test("flags fractional and too-low numbers", () => {
    const errors = validateItemForm(
      formWith({
        name: "Mug",
        price: "-1",
        stock: "1.5",
        maxPerUser: "-2",
        grantAmountDollars: "0",
      }),
    );
    expect(Object.keys(errors).sort()).toEqual([
      "grantAmountDollars",
      "maxPerUser",
      "price",
      "stock",
    ]);
  });

  test("flags an unparseable image url", () => {
    expect(
      validateItemForm(
        formWith({ name: "Mug", price: "1", imageUrl: "not a url" }),
      ).imageUrl,
    ).toBeDefined();
  });

  test("flags a bad regional price and accepts a blank one", () => {
    const base = { name: "Mug", price: "1" };
    expect(
      validateItemForm(formWith({ ...base, regionPrice_in: "2.5" })).regionalPrices,
    ).toBeDefined();
    expect(
      validateItemForm(formWith({ ...base, regionPrice_in: "" })).regionalPrices,
    ).toBeUndefined();
  });

  test("accepts blank and valid cost fields", () => {
    const base = { name: "Mug", price: "1" };
    expect(validateItemForm(formWith({ ...base, costDollars: "" }))).toEqual({});
    expect(
      validateItemForm(
        formWith({
          ...base,
          costDollars: "4.50",
          sourcingUrl: "https://example.com/mug",
          sourcingNotes: "bulk",
        }),
      ),
    ).toEqual({});
  });

  test("flags a negative or absurd cost", () => {
    const base = { name: "Mug", price: "1" };
    expect(validateItemForm(formWith({ ...base, costDollars: "-3" })).costDollars).toBeDefined();
    expect(validateItemForm(formWith({ ...base, costDollars: "99999" })).costDollars).toBeDefined();
    expect(validateItemForm(formWith({ ...base, costDollars: "abc" })).costDollars).toBeDefined();
  });

  test("flags a sourcing link that is not https", () => {
    const base = { name: "Mug", price: "1" };
    expect(
      validateItemForm(formWith({ ...base, sourcingUrl: "http://example.com" })).sourcingUrl,
    ).toBeDefined();
    expect(
      validateItemForm(formWith({ ...base, sourcingUrl: "nope" })).sourcingUrl,
    ).toBeDefined();
  });

  test("flags a bad regional cost", () => {
    const base = { name: "Mug", price: "1" };
    expect(
      validateItemForm(formWith({ ...base, regionCost_in: "abc" })).regionalPrices,
    ).toBeDefined();
    expect(
      validateItemForm(formWith({ ...base, regionCost_in: "3.20" })).regionalPrices,
    ).toBeUndefined();
  });
});
