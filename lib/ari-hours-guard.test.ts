import { describe, expect, test } from "bun:test";

import { approvedHoursFrom } from "./ari-review-fields";

describe("approvedHoursFrom", () => {
  test("prefers exact seconds, which is the field Ari says to read", () => {
    expect(approvedHoursFrom({ approved_seconds: 7288 })).toBeCloseTo(2.0244, 4);
  });

  test("seconds win over both legacy fields when all three are present", () => {
    expect(
      approvedHoursFrom({ approved_seconds: 3600, approved_minutes: 60, approved_hours: 1 }),
    ).toBe(1);
  });

  test("converts minutes when seconds are absent", () => {
    expect(approvedHoursFrom({ approved_minutes: 90 })).toBe(1.5);
  });

  test("falls back to hours last", () => {
    expect(approvedHoursFrom({ approved_hours: 10 })).toBe(10);
  });

  test("prefers minutes over hours, which are the lossy pair", () => {
    expect(approvedHoursFrom({ approved_minutes: 121, approved_hours: 2 })).toBeCloseTo(
      2.0167,
      4,
    );
  });

  test("returns undefined when Ari sent no figure at all", () => {
    expect(approvedHoursFrom({})).toBeUndefined();
    expect(approvedHoursFrom({ approved_seconds: null, approved_minutes: null })).toBeUndefined();
  });

  test("does not treat an explicit zero as a figure", () => {
    expect(approvedHoursFrom({ approved_seconds: 0, approved_minutes: 90 })).toBe(0);
    expect(approvedHoursFrom({ approved_hours: 0 })).toBe(0);
  });

  test("carries a large legitimate award through", () => {
    expect(approvedHoursFrom({ approved_hours: 33 })).toBe(33);
    expect(approvedHoursFrom({ approved_seconds: 33 * 3600 })).toBe(33);
  });

  test("does not itself cap: that is creditsForHours' job, and it logs", () => {
    expect(approvedHoursFrom({ approved_seconds: 3600 * 5000 })).toBe(5000);
  });
});