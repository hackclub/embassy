import { describe, expect, test } from "bun:test";
import type { StreakLeaderboardEntry } from "./services/streak-leaderboard.service";
import { buildDailyLeaderboardMessage } from "./streak-leaderboard-message";

function entry(
  overrides: Partial<StreakLeaderboardEntry>,
): StreakLeaderboardEntry {
  return {
    rank: 1,
    userId: "u1",
    name: "Keyaan",
    image: null,
    slackId: null,
    current: 1,
    longest: 1,
    totalDays: 1,
    totalSeconds: 3600,
    freezeActive: false,
    ...overrides,
  };
}

describe("buildDailyLeaderboardMessage", () => {
  test("renders the header, thanks line and a medal for the top entry", () => {
    const message = buildDailyLeaderboardMessage([entry({ current: 1 })]);
    expect(message.text).toContain("Daily Streak Leaderboard!!");
    expect(message.text).toContain("Thanks for feeding me!");
    expect(message.text).toContain(":first_place_medal: Keyaan — 1 days");
  });

  test("medals the podium and numbers the rest", () => {
    const entries = [1, 2, 3, 4, 5].map((current) =>
      entry({ rank: current, current, name: `maker-${current}` }),
    );
    const text = buildDailyLeaderboardMessage(entries).text;
    expect(text).toContain(":first_place_medal: maker-1 — 1 days");
    expect(text).toContain(":second_place_medal: maker-2 — 2 days");
    expect(text).toContain(":third_place_medal: maker-3 — 3 days");
    expect(text).toContain("4. maker-4 — 4 days");
    expect(text).toContain("5. maker-5 — 5 days");
  });

  test("escapes names so they cannot smuggle mrkdwn", () => {
    const text = buildDailyLeaderboardMessage([
      entry({ name: "A <B> & C" }),
    ]).text;
    expect(text).toContain("A &lt;B&gt; &amp; C");
    expect(text).not.toContain("<B>");
  });
});
