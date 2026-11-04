import { describe, expect, it } from "bun:test";
import { STREAK_DAY_SECONDS, recentDayKeys } from "@/lib/daily-streak";
import {
  activeStreakScores,
  assignStreakRanks,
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
      undefined,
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

  it("drops a maker whose days were not journaled", () => {
    const byUser = new Map([
      ["journaled", days({ 0: HOUR, 1: HOUR })],
      ["no-journal", days({ 0: HOUR, 1: HOUR })],
    ]);
    const journaled = new Map<string, Set<string>>([
      ["journaled", new Set(recentDayKeys(NOW, 40).slice(0, 2))],
    ]);
    const ranked = activeStreakScores(
      byUser,
      NOW,
      STREAK_DAY_SECONDS,
      journaled,
    );
    expect(ranked.map((row) => row.userId)).toEqual(["journaled"]);
    expect(ranked[0]?.current).toBe(2);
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
