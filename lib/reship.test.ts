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
    expect(capToReshipHours(9, null)).toBe(9);
  });
  test("a reship is capped at its own new hours", () => {
    expect(capToReshipHours(5, 3)).toBe(3);
    expect(capToReshipHours(1, 3)).toBe(1);
    expect(capToReshipHours(undefined, 3)).toBeUndefined();
  });
  test("only a reship gets a reviewer note", () => {
    expect(reshipReviewerNote(null, 2)).toBeNull();
    const note = reshipReviewerNote(2, 3);
    expect(note).toContain("2h was counted on earlier ships");
    expect(note).toContain("3h tracked since then");
  });
  test("hours the maker typed are not called tracked", () => {
    const note = reshipReviewerNote(2, 3, true);
    expect(note).toContain("maker typed 3h");
    expect(note).toContain("not tracked time");
    expect(note).toContain("2h was counted on earlier ships");
  });
});
