import { describe, expect, test } from "bun:test";
import { orderQueue, parseQueue } from "./shop-queue";

const item = { separateQueue: false, grantAmountCents: null };

describe("parseQueue", () => {
  test("falls back to the manual queue", () => {
    expect(parseQueue(undefined)).toBe("manual");
    expect(parseQueue("normal")).toBe("manual");
    expect(parseQueue("grants")).toBe("grants");
    expect(parseQueue("passports")).toBe("passports");
  });
});

describe("orderQueue", () => {
  test("puts a plain item in the manual queue", () => {
    expect(orderQueue({ fulfillmentMethod: null, item })).toBe("manual");
  });

  test("moves an order sent as a grant into the grant queue", () => {
    expect(orderQueue({ fulfillmentMethod: "GRANT", item })).toBe("grants");
    expect(
      orderQueue({ fulfillmentMethod: "GRANT", item: { ...item, separateQueue: true } }),
    ).toBe("grants");
  });

  test("puts grant items in the grant queue", () => {
    expect(orderQueue({ fulfillmentMethod: null, item: { ...item, grantAmountCents: 500 } })).toBe(
      "grants",
    );
  });

  test("keeps passports separate", () => {
    expect(orderQueue({ fulfillmentMethod: null, item: { ...item, separateQueue: true } })).toBe(
      "passports",
    );
  });
});
