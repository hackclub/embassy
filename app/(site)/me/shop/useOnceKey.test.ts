import { describe, expect, test } from "bun:test";
import { forgetOnceKey, onceKeyFor } from "./useOnceKey";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

describe("onceKeyFor", () => {
  const order = { itemId: "sticker", quantity: "1" };

  test("keeps the key for a retry, even if the price or note changed", () => {
    const first = onceKeyFor(form({ ...order, expectedPrice: "10", note: "blue" }));
    expect(onceKeyFor(form({ ...order, expectedPrice: "12" })).key).toBe(first.key);
  });

  test("makes a new key for another order and once answered", () => {
    const first = onceKeyFor(form(order));
    expect(onceKeyFor(form({ ...order, quantity: "2" })).key).not.toBe(first.key);
    expect(onceKeyFor(form({ ...order, region: "in" })).key).not.toBe(first.key);
    forgetOnceKey(first.intent);
    expect(onceKeyFor(form(order)).key).not.toBe(first.key);
  });
});
