import { describe, expect, it } from "bun:test";
import {
  STREAK_DAY_SECONDS,
  currentStreak,
  dayKeyUTC,
  longestStreak,
  qualifyingDays,
  recentDayKeys,
  summariseStreak,
} from "./daily-streak";
import { latestStreakRun } from "./streak-events";

const NOW = new Date("2026-03-15T12:00:00.000Z");
const TODAY = dayKeyUTC(NOW);
const HOUR = STREAK_DAY_SECONDS;

const days = (spec: Record<number, number>): Map<string, number> => {
  const out = new Map<string, number>();
  for (const [ago, seconds] of Object.entries(spec)) {
    out.set(recentDayKeys(NOW, 40)[Number(ago)]!, seconds);
  }
  return out;
};

describe("day keys", () => {
  it("buckets in UTC so a streak can't shift with server location", () => {
    expect(dayKeyUTC(new Date("2026-03-15T23:59:59.999Z"))).toBe("2026-03-15");
    expect(dayKeyUTC(new Date("2026-03-16T00:00:00.000Z"))).toBe("2026-03-16");
  });

  it("lists recent days newest first", () => {
    expect(recentDayKeys(NOW, 3)).toEqual([
      "2026-03-15",
      "2026-03-14",
      "2026-03-13",
    ]);
  });
});

describe("qualifying days", () => {
  it("needs a full hour of tracked time", () => {
    expect(qualifyingDays(days({ 0: HOUR - 1 })).size).toBe(0);
    expect(qualifyingDays(days({ 0: HOUR })).size).toBe(1);
    expect(qualifyingDays(days({ 0: HOUR + 1 })).size).toBe(1);
  });

  it("never counts a day whose total is unknown or negative", () => {
    const bad = new Map([
      ["2026-03-15", Number.NaN],
      ["2026-03-14", -50],
    ]);
    expect(qualifyingDays(bad).size).toBe(0);
  });
});

describe("current streak", () => {
  it("counts consecutive days ending today", () => {
    expect(
      currentStreak(qualifyingDays(days({ 0: HOUR, 1: HOUR, 2: HOUR })), TODAY),
    ).toBe(3);
  });

  it("survives today before it qualifies", () => {
    expect(
      currentStreak(qualifyingDays(days({ 1: HOUR, 2: HOUR })), TODAY),
    ).toBe(2);
  });

  it("breaks on a missed day", () => {
    const q = qualifyingDays(days({ 0: HOUR, 2: HOUR, 3: HOUR }));
    expect(currentStreak(q, TODAY)).toBe(1);
  });

  it("is zero with nothing recent", () => {
    expect(currentStreak(qualifyingDays(days({ 9: HOUR })), TODAY)).toBe(0);
  });

  it("is zero when only today is missing and yesterday is too", () => {
    expect(currentStreak(qualifyingDays(days({ 2: HOUR })), TODAY)).toBe(0);
  });

  it("keeps going through a frozen day that has no work on it", () => {
    const q = qualifyingDays(days({ 2: HOUR, 3: HOUR }));
    const frozen = new Set([recentDayKeys(NOW, 40)[1]!]);
    expect(currentStreak(q, TODAY)).toBe(0);
    expect(currentStreak(q, TODAY, frozen)).toBe(2);
  });
});

describe("longest streak", () => {
  it("finds the best historical run, not just the current one", () => {
    const q = qualifyingDays(
      days({
        0: HOUR,
        1: HOUR,
        2: HOUR,
        3: HOUR,
        4: HOUR,
        6: HOUR,
        7: HOUR,
        8: HOUR,
      }),
    );
    expect(currentStreak(q, TODAY)).toBe(5);
    expect(longestStreak(q)).toBe(5);
  });

  it("keeps a longer past run as the record", () => {
    const q = qualifyingDays(
      days({ 0: HOUR, 5: HOUR, 6: HOUR, 7: HOUR, 8: HOUR }),
    );
    expect(currentStreak(q, TODAY)).toBe(1);
    expect(longestStreak(q)).toBe(4);
  });

  it("handles an empty set and a single day", () => {
    expect(longestStreak(new Set())).toBe(0);
    expect(longestStreak(qualifyingDays(days({ 4: HOUR })))).toBe(1);
  });
});

describe("summary", () => {
  it("totals only qualifying days, and only their time", () => {
    const s = summariseStreak(
      days({ 0: HOUR * 2, 1: HOUR, 2: 30 * 60 }),
      TODAY,
    );
    expect(s.current).toBe(2);
    expect(s.longest).toBe(2);
    expect(s.totalDays).toBe(2);
    expect(s.totalSeconds).toBe(HOUR * 3);
  });

  it("reports an empty record rather than throwing", () => {
    expect(summariseStreak(new Map(), TODAY)).toEqual({
      current: 0,
      longest: 0,
      totalDays: 0,
      totalSeconds: 0,
    });
  });
});

describe("a frozen day that was coded anyway", () => {
  const coded = new Set(["2026-03-13", "2026-03-14", "2026-03-15"]);

  it("still counts towards the current and longest streak", () => {
    const frozen = new Set(["2026-03-14"]);
    expect(currentStreak(coded, "2026-03-15", frozen)).toBe(3);
    expect(longestStreak(coded, frozen)).toBe(3);
  });

  it("is counted by the celebration run too", () => {
    const seconds = new Map([...coded].map((day) => [day, HOUR]));
    const run = latestStreakRun(seconds, "2026-03-15", new Set(["2026-03-14"]));
    expect(run?.length).toBe(3);
  });

  it("never leaves the longest streak below the current one across a freeze", () => {
    const seconds = new Map([["2026-03-13", HOUR], ["2026-03-15", HOUR]]);
    const summary = summariseStreak(seconds, "2026-03-15", HOUR, new Set(["2026-03-14"]));
    expect(summary).toMatchObject({ current: 2, longest: 2 });
  });
});
