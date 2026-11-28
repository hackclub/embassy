import { describe, expect, it } from "bun:test";
import { buildStreakWeek } from "./streakWeek";

const now = new Date("2026-11-28T15:00:00.000Z");

describe("buildStreakWeek", () => {
  it("lists the last seven days oldest first, ending today", () => {
    const week = buildStreakWeek(new Map(), new Set(), now);
    expect(week.map((day) => day.dayKey)).toEqual([
      "2026-11-22",
      "2026-11-23",
      "2026-11-24",
      "2026-11-25",
      "2026-11-26",
      "2026-11-27",
      "2026-11-28",
    ]);
  });

  it("marks met, frozen, missed and an unfinished today", () => {
    const seconds = new Map([
      ["2026-11-27", 3600],
      ["2026-11-26", 3599],
    ]);
    const week = buildStreakWeek(seconds, new Set(["2026-11-25"]), now);
    expect(week.map((day) => day.state)).toEqual([
      "missed",
      "missed",
      "missed",
      "frozen",
      "missed",
      "met",
      "today",
    ]);
  });

  it("counts today as met once it reaches the threshold", () => {
    const week = buildStreakWeek(
      new Map([["2026-11-28", 4000]]),
      new Set(),
      now,
    );
    expect(week.at(-1)?.state).toBe("met");
  });

  it("prefers met over frozen for the same day", () => {
    const week = buildStreakWeek(
      new Map([["2026-11-27", 3600]]),
      new Set(["2026-11-27"]),
      now,
    );
    expect(week.at(-2)?.state).toBe("met");
  });
});
