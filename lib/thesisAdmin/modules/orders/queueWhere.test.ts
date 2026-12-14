import { describe, expect, test } from "bun:test";
import { queueWhere } from "./serialize";

describe("queueWhere", () => {
  test("manual keeps orders whose fulfillment method is unset", () => {
    const where = queueWhere("manual");
    expect(where).not.toHaveProperty("NOT");
    expect(where.OR).toContainEqual({ fulfillmentMethod: null });
    expect(where.item).toMatchObject({ grantAmountCents: null, separateQueue: false });
  });
});
