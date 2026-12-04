import { describe, expect, test } from "bun:test";
import {
  capToReshipHours,
  newSecondsSince,
  reshipReviewerNote,
  shortOfReshipProgress,
} from "./reship";

describe("reship hours", () => {
  test("new seconds never go negative", () => {
    expect(newSecondsSince(18000, 2)).toBe(10800);
    expect(newSecondsSince(3600, 2)).toBe(0);
  });
  test("two new hours is the floor", () => {
    expect(shortOfReshipProgress(7200)).toBeNull();
    expect(shortOfReshipProgress(7199)).toContain("1h 59m");
  });
  test("a first ship is never capped", () => {
    expect(capToReshipHours(9, { hackatimeHours: 2 })).toBe(9);
    expect(capToReshipHours(9, { hackatimeHours: 2, reshipBaselineHours: null })).toBe(9);
  });
  test("a reship is capped at its own new hours", () => {
    const ship = { hackatimeHours: 3, reshipBaselineHours: 2 };
    expect(capToReshipHours(5, ship)).toBe(3);
    expect(capToReshipHours(1, ship)).toBe(1);
    expect(capToReshipHours(undefined, ship)).toBeUndefined();
  });
  test("a journal-only reship has no tracked hours to cap against", () => {
    const ship = { hackatimeHours: null, reshipBaselineHours: 4, hackatimeWaived: true };
    expect(capToReshipHours(6, ship)).toBe(6);
  });
  test("only a reship gets a reviewer note", () => {
    expect(reshipReviewerNote({ hackatimeHours: 2 })).toBeNull();
    const note = reshipReviewerNote({ hackatimeHours: 3, reshipBaselineHours: 2 });
    expect(note).toContain("2h was counted on earlier ships");
    expect(note).toContain("3h tracked since then");
  });
});
