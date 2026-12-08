import { describe, expect, test } from "bun:test";

import { approvedHoursFrom, deflatedClaimedHours } from "./ari-review-fields";
import { journalProgramMinutes } from "./ari-journals";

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

  test("subtracts program-added minutes from the approved figure", () => {
    // 4h approved, 1h program-added → 3h real
    expect(
      approvedHoursFrom({
        approved_minutes: 240,
        minutes_breakdown: { program: 60 },
      }),
    ).toBeCloseTo(3, 4);
  });

  test("subtracts program-added seconds from the approved figure", () => {
    expect(
      approvedHoursFrom({
        approved_seconds: 14400,
        seconds_breakdown: { program: 3600 },
      }),
    ).toBeCloseTo(3, 4);
  });

  test("does not subtract when program breakdown is absent or zero", () => {
    expect(approvedHoursFrom({ approved_hours: 5 })).toBe(5);
    expect(
      approvedHoursFrom({
        approved_hours: 5,
        minutes_breakdown: { program: 0 },
      }),
    ).toBe(5);
    expect(
      approvedHoursFrom({
        approved_hours: 5,
        minutes_breakdown: { program: null },
      }),
    ).toBe(5);
  });

  test("does not subtract when program breakdown is negative", () => {
    expect(
      approvedHoursFrom({
        approved_hours: 5,
        minutes_breakdown: { program: -30 },
      }),
    ).toBe(5);
  });

  test("prefers minutes_breakdown.program over seconds_breakdown.program", () => {
    expect(
      approvedHoursFrom({
        approved_minutes: 300,
        minutes_breakdown: { program: 60 },
        seconds_breakdown: { program: 3600 },
      }),
    ).toBeCloseTo(4, 4);
  });
});
describe("journal hours in the program bucket", () => {
  test("the placeholder minute is still taken off when no journal hours were reported", () => {
    expect(
      approvedHoursFrom({ approved_minutes: 121, minutes_breakdown: { program: 1 } as never }),
    ).toBe(2);
  });

  test("journal hours sent as program time are paid", () => {
    expect(
      approvedHoursFrom(
        { approved_minutes: 390, minutes_breakdown: { program: 390 } as never },
        { payableProgramHours: 6.5 },
      ),
    ).toBe(6.5);
  });

  test("a reviewer cut to the journal hours pays only what was approved", () => {
    expect(
      approvedHoursFrom(
        { approved_minutes: 300, minutes_breakdown: { program: 300 } as never },
        { payableProgramHours: 6.5 },
      ),
    ).toBe(5);
  });

  test("program time beyond the reported journal hours is still taken off", () => {
    expect(
      approvedHoursFrom(
        { approved_minutes: 420, minutes_breakdown: { program: 420 } as never },
        { payableProgramHours: 6.5 },
      ),
    ).toBe(6.5);
  });
});

describe("journalProgramMinutes", () => {
  const snapshot = {
    journalHours: 6.5,
    journalUrl: "https://github.com/you/lamp/blob/main/journal.md",
    journalMarkdown: "Day 1: wired the charger, 2h.",
    journalFetchedAt: new Date("2026-11-09T12:00:00Z"),
  };

  test("matches the program minutes sent to ari", () => {
    expect(journalProgramMinutes(snapshot)).toBe(390);
  });

  test("is zero when no journal was saved, so the placeholder minute is never paid", () => {
    expect(journalProgramMinutes({ ...snapshot, journalMarkdown: null })).toBe(0);
    expect(journalProgramMinutes({ ...snapshot, journalHours: null })).toBe(0);
    expect(
      approvedHoursFrom(
        { approved_minutes: 121, minutes_breakdown: { program: 1 } as never },
        { payableProgramHours: journalProgramMinutes({ ...snapshot, journalMarkdown: null }) / 60 },
      ),
    ).toBe(2);
  });
});

describe("deflatedClaimedHours", () => {
  test("does not pay ari's inflated lapse plus hackatime total over the claimed hours", () => {
    expect(
      deflatedClaimedHours(
        { approved_seconds: 31490, minutes_breakdown: { hackatime: 83, journals: 0, lapse: 442, program: 0 } },
        7.73,
      ),
    ).toBeCloseTo(7.73, 1);
  });

  test("applies ari's deflation ratio to the claimed hours", () => {
    expect(
      deflatedClaimedHours(
        { approved_seconds: 8 * 3600, minutes_breakdown: { hackatime: 600, journals: 0, lapse: 0, program: 0 } },
        9,
      ),
    ).toBeCloseTo(7.2, 5);
  });

  test("reads the seconds breakdown when it is present", () => {
    expect(
      deflatedClaimedHours(
        { approved_seconds: 4 * 3600, seconds_breakdown: { hackatime: 8 * 3600 } },
        6,
      ),
    ).toBeCloseTo(3, 5);
  });

  test("falls back to the smaller of claimed and reported without a breakdown", () => {
    expect(deflatedClaimedHours({ approved_hours: 9 }, 5)).toBe(5);
    expect(deflatedClaimedHours({ approved_hours: 3 }, 5)).toBe(3);
  });

  test("keeps the reported hours when nothing was claimed", () => {
    expect(deflatedClaimedHours({ approved_hours: 6 }, null)).toBe(6);
    expect(deflatedClaimedHours({ approved_hours: 6 }, 0)).toBe(6);
  });

  test("never exceeds the claimed hours or what ari reported", () => {
    const breakdown = { hackatime: 120, journals: 0, lapse: 0, program: 0 };
    expect(deflatedClaimedHours({ approved_minutes: 240, minutes_breakdown: breakdown }, 3)).toBe(3);
    expect(deflatedClaimedHours({ approved_minutes: 120, minutes_breakdown: breakdown }, 10)).toBe(2);
  });

  test("has no figure when ari sent no hours", () => {
    expect(deflatedClaimedHours({}, 5)).toBeUndefined();
  });
});
