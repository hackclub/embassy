import { describe, expect, test } from "bun:test";
import { hasAcceptedShopTerms, shopTermsVersion } from "./shop-terms";

describe("hasAcceptedShopTerms", () => {
  test("someone who never accepted has to accept", () => {
    expect(hasAcceptedShopTerms(null)).toBe(false);
    expect(hasAcceptedShopTerms(undefined)).toBe(false);
  });

  test("accepting an older version asks again", () => {
    expect(hasAcceptedShopTerms(shopTermsVersion - 1)).toBe(false);
  });

  test("the current version is accepted", () => {
    expect(hasAcceptedShopTerms(shopTermsVersion)).toBe(true);
  });
});
