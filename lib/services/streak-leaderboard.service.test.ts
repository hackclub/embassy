import { describe, expect, it } from "bun:test";
import { STREAK_DAY_SECONDS, recentDayKeys } from "@/lib/daily-streak";
import {
  activeStreakScores,
  assignStreakRanks,
  boardStandings,
  chaseFor,
  dayMarks,
  yesterdayRanks,
  type BoardStanding,
  dailyActivityFrom,
} from "./streak-leaderboard.service";

const NOW = new Date("2026-03-15T12:00:00.000Z");
const HOUR = STREAK_DAY_SECONDS;

const days = (agoToSeconds: Record<number, number>): Map<string, number> => {
  const out = new Map<string, number>();
  for (const [ago, seconds] of Object.entries(agoToSeconds)) {
    out.set(recentDayKeys(NOW, 40)[Number(ago)]!, seconds);
  }
  return out;
};

const ids = (byUser: Map<string, Map<string, number>>): string[] =>
  activeStreakScores(byUser, NOW).map((row) => row.userId);

describe("active streak scores", () => {
  it("returns nothing for an empty record", () => {
    expect(activeStreakScores(new Map(), NOW)).toEqual([]);
  });

  it("drops a maker who missed a full UTC day", () => {
    const byUser = new Map([
      ["live-streak", days({ 1: HOUR, 2: HOUR })],
      ["broke-yesterday", days({ 2: HOUR, 3: HOUR })],
      ["never-qualified", days({ 2: HOUR / 2 })],
    ]);
    expect(ids(byUser)).toEqual(["live-streak"]);
  });

  it("keeps a maker whose missed day is covered by a freeze", () => {
    const byUser = new Map([["frozen", days({ 2: HOUR, 3: HOUR })]]);
    const frozenByUser = new Map([
      ["frozen", new Set([recentDayKeys(NOW, 2)[1]!])],
    ]);
    const rows = activeStreakScores(
      byUser,
      NOW,
      STREAK_DAY_SECONDS,
      frozenByUser,
    );
    expect(rows.map((row) => [row.userId, row.current])).toEqual([
      ["frozen", 2],
    ]);
  });

  it("keeps a maker while today is still in progress", () => {
    const byUser = new Map([["today-pending", days({ 1: HOUR, 2: HOUR })]]);
    expect(ids(byUser)).toEqual(["today-pending"]);
  });

  it("sorts by current, longest, totalDays, then totalSeconds", () => {
    const byUser = new Map([
      ["current-leader", days({ 0: HOUR * 2, 1: HOUR, 2: HOUR })],
      ["longest-run", days({ 0: HOUR, 1: HOUR, 3: HOUR, 4: HOUR, 5: HOUR })],
      ["extra-day", days({ 0: HOUR, 1: HOUR, 7: HOUR })],
      ["long-day", days({ 0: HOUR * 2, 1: HOUR })],
      ["plain-day", days({ 0: HOUR, 1: HOUR })],
    ]);
    expect(ids(byUser)).toEqual([
      "current-leader",
      "longest-run",
      "extra-day",
      "long-day",
      "plain-day",
    ]);
  });
});

describe("streak ranks", () => {
  it("shares a rank across equal streaks and skips the next", () => {
    const byUser = new Map([
      ["streak-one", days({ 0: HOUR, 1: HOUR, 2: HOUR })],
      ["streak-two", days({ 0: HOUR, 1: HOUR, 2: HOUR })],
      ["tied-user", days({ 0: HOUR, 1: HOUR, 2: HOUR })],
      ["shorter-streak", days({ 0: HOUR, 1: HOUR })],
    ]);
    const ranked = assignStreakRanks(activeStreakScores(byUser, NOW));
    expect(ranked.map((row) => row.rank)).toEqual([1, 1, 1, 4]);
  });

  it("assigns strict ranks when every streak differs", () => {
    const byUser = new Map([
      ["top", days({ 0: HOUR, 1: HOUR, 2: HOUR })],
      ["middle", days({ 0: HOUR, 1: HOUR })],
      ["bottom", days({ 0: HOUR })],
    ]);
    const ranked = assignStreakRanks(activeStreakScores(byUser, NOW));
    expect(ranked.map((row) => row.rank)).toEqual([1, 2, 3]);
  });
});

describe("daily activity", () => {
  it("counts makers with logged seconds per day and fills gaps", () => {
    const byUser = new Map([
      [
        "a",
        new Map([
          ["2026-03-13", 10],
          ["2026-03-15", 5],
        ]),
      ],
      ["b", new Map([["2026-03-15", 0]])],
    ]);
    expect(dailyActivityFrom(byUser, "2026-03-13", NOW)).toEqual([
      { day: "2026-03-13", makers: 1 },
      { day: "2026-03-14", makers: 0 },
      { day: "2026-03-15", makers: 1 },
    ]);
  });
});

describe("day marks", () => {
  const key = (ago: number) => recentDayKeys(NOW, 40)[ago]!;

  it("shows thirty days with today open for a maker with nothing", () => {
    expect(dayMarks(undefined, undefined, NOW)).toBe(`${"m".repeat(29)}o`);
  });

  it("reads oldest first, coded and frozen", () => {
    expect(
      dayMarks(days({ 0: HOUR, 1: HOUR }), new Set([key(2)]), NOW),
    ).toBe(`${"m".repeat(27)}fcc`);
  });

  it("keeps today open under an hour", () => {
    expect(dayMarks(days({ 0: HOUR - 1 }), undefined, NOW).at(-1)).toBe("o");
  });

  it("covers today with a freeze, and prefers coding over a freeze", () => {
    const frozen = new Set([key(0)]);
    expect(dayMarks(undefined, frozen, NOW).at(-1)).toBe("f");
    expect(dayMarks(days({ 0: HOUR }), frozen, NOW).at(-1)).toBe("c");
  });
});

describe("movement since yesterday", () => {
  const standings = (byUser: Map<string, Map<string, number>>) =>
    boardStandings(
      byUser,
      new Map(),
      assignStreakRanks(activeStreakScores(byUser, NOW)),
      NOW,
    ).map((row) => [row.userId, row.rank, row.move]);

  it("ranks yesterday without today's hours", () => {
    const byUser = new Map([
      ["today", days({ 0: HOUR, 1: HOUR })],
      ["older", days({ 1: HOUR, 2: HOUR })],
    ]);
    expect([...yesterdayRanks(byUser, new Map(), NOW)]).toEqual([
      ["older", 1],
      ["today", 2],
    ]);
    expect(standings(byUser)).toEqual([
      ["today", 1, 1],
      ["older", 1, 0],
    ]);
  });

  it("moves makers up when a streak above them broke", () => {
    const byUser = new Map([
      ["broke", days({ 2: HOUR, 3: HOUR, 4: HOUR })],
      ["stayed", days({ 1: HOUR, 2: HOUR })],
    ]);
    expect(standings(byUser)).toEqual([["stayed", 1, 1]]);
  });

  it("marks no movement for a new arrival", () => {
    expect(standings(new Map([["new", days({ 0: HOUR })]]))).toEqual([
      ["new", 1, 0],
    ]);
  });

  it("is empty when nobody is on the board", () => {
    expect(yesterdayRanks(new Map(), new Map(), NOW).size).toBe(0);
    expect(standings(new Map())).toEqual([]);
  });
});

describe("own standing", () => {
  const row = (userId: string, current: number): BoardStanding => ({
    userId,
    current,
    rank: 1,
    move: 0,
  });
  const everyone = [row("a", 9), row("b", 9), row("c", 7)];

  it("says who is right above", () => {
    expect(chaseFor(everyone, "a")).toEqual({ kind: "top" });
    expect(chaseFor(everyone, "b")).toEqual({ kind: "level", userId: "a" });
    expect(chaseFor(everyone, "c")).toEqual({
      kind: "behind",
      userId: "b",
      days: 2,
    });
  });

  it("has nothing for a maker off the board or an empty board", () => {
    expect(chaseFor(everyone, "z")).toBeNull();
    expect(chaseFor([], "a")).toBeNull();
  });
});
