import { describe, expect, test } from "bun:test";
import { creditsForHours } from "./helpers";
import { zinePayoutPerHourCents } from "./budget";
import { CREDITS_PER_HOUR, MAX_CREDIT_ADJUSTMENT, MAX_REVIEWABLE_HOURS } from "./constants";

describe("creditsForHours", () => {
  test("converts at ten credits an hour and rounds down", () => {
    expect(CREDITS_PER_HOUR).toBe(10);
    expect(creditsForHours(1)).toBe(10);
    expect(creditsForHours(12.5)).toBe(125);
    expect(creditsForHours(0.39)).toBe(3);
  });

  test("no hours means no credits", () => {
    expect(creditsForHours(null)).toBe(0);
  });

  test("negative and non-finite figures pay nothing rather than going backwards", () => {
    expect(creditsForHours(-1)).toBe(0);
    expect(creditsForHours(-0.5)).toBe(0);
    expect(creditsForHours(Number.NaN)).toBe(0);
    expect(creditsForHours(Number.POSITIVE_INFINITY)).toBe(0);
    expect(creditsForHours(Number.NEGATIVE_INFINITY)).toBe(0);
  });

  test("the ceiling is a figure that means something for this program", () => {
    expect(MAX_REVIEWABLE_HOURS).toBe(2_000);
    expect(creditsForHours(MAX_REVIEWABLE_HOURS)).toBe(20_000);
    expect(creditsForHours(MAX_REVIEWABLE_HOURS) * 2).toBeLessThan(Number.MAX_SAFE_INTEGER);
  });

  test("a year of nothing is well clear of the ceiling", () => {
    expect(24 * 365).toBeGreaterThan(MAX_REVIEWABLE_HOURS);
    expect(creditsForHours(24 * 365)).toBe(0);
  });

  test("a figure above the ceiling pays nothing, it does not pay the maximum", () => {
    expect(creditsForHours(MAX_REVIEWABLE_HOURS + 0.01)).toBe(0);
    expect(creditsForHours(50_000)).toBe(0);
    expect(creditsForHours(100_000)).toBe(0);
    expect(creditsForHours(1_000_000)).toBe(0);
  });

  test("a figure above the ceiling pays less than one just under it", () => {
    expect(creditsForHours(MAX_REVIEWABLE_HOURS + 1)).toBeLessThan(
      creditsForHours(MAX_REVIEWABLE_HOURS),
    );
  });

  test("never throws, so the Ari webhook transaction can still commit its receipt", () => {
    for (const hours of [null, 0, -1, 12.5, 1_999.9, 2_000, 2_000.1, 1e12, Number.NaN]) {
      expect(() => creditsForHours(hours)).not.toThrow();
    }
  });

  test("the award is always a whole number of credits inside an integer column", () => {
    for (const hours of [0, 0.001, 1, 7.77, 123.456, 1_999.999]) {
      const credits = creditsForHours(hours);
      expect(Number.isInteger(credits)).toBe(true);
      expect(credits).toBeGreaterThanOrEqual(0);
      expect(credits).toBeLessThanOrEqual(2_147_483_647);
    }
  });

  test("a manual adjustment can still exceed what a webhook award can", () => {
    expect(MAX_CREDIT_ADJUSTMENT).toBeGreaterThan(creditsForHours(MAX_REVIEWABLE_HOURS));
  });
});

describe("creditsForHours with a zine", () => {
  test("pays 11 stamps per hour, rounded down", () => {
    expect(creditsForHours(1, { hasZine: true })).toBe(11);
    expect(creditsForHours(12.5, { hasZine: true })).toBe(137);
    expect(creditsForHours(0.09, { hasZine: true })).toBe(0);
  });

  test("keeps the no-zine rate when asked explicitly", () => {
    expect(creditsForHours(2, { hasZine: false })).toBe(creditsForHours(2));
  });

  test("keeps every guard", () => {
    expect(creditsForHours(null, { hasZine: true })).toBe(0);
    expect(creditsForHours(-1, { hasZine: true })).toBe(0);
    expect(creditsForHours(Number.NaN, { hasZine: true })).toBe(0);
    expect(creditsForHours(MAX_REVIEWABLE_HOURS + 0.01, { hasZine: true })).toBe(0);
    expect(creditsForHours(MAX_REVIEWABLE_HOURS, { hasZine: true })).toBe(MAX_REVIEWABLE_HOURS * 11);
  });

  test("never pays above five dollars an hour", () => {
    expect(zinePayoutPerHourCents).toBe(495);
    expect(zinePayoutPerHourCents).toBeLessThanOrEqual(500);
  });
});
