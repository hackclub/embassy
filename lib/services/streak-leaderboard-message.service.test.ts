import { beforeEach, describe, expect, test } from "bun:test";
import type { SlackMessage } from "@/lib/slack";
import type { StreakLeaderboardEntry } from "./streak-leaderboard.service";
import type { DailyLeaderboardDeps } from "./streak-leaderboard-message.service";
import { postDailyLeaderboard } from "./streak-leaderboard-message.service";

const DAY = "2026-10-24";
const NOW = new Date("2026-10-24T00:00:00.000Z");
const CHANNEL = "C123";

function entry(rank: number): StreakLeaderboardEntry {
  return {
    rank,
    userId: `u${rank}`,
    name: `maker-${rank}`,
    image: null,
    slackId: null,
    current: rank,
    longest: rank,
    totalDays: rank,
    totalSeconds: rank * 3600,
    freezeActive: false,
  };
}

type FakeDeps = DailyLeaderboardDeps & {
  posted: Array<{ channelId: string; text: string }>;
  recorded: Array<{ day: string; channelId: string; messageTs: string | null }>;
};

let postedDays: string[];
let postShouldFail = false;
let leaderboard: StreakLeaderboardEntry[];
let fake: FakeDeps;

function makeFakeDeps(): FakeDeps {
  const posted: FakeDeps["posted"] = [];
  const recorded: FakeDeps["recorded"] = [];
  return {
    posted,
    recorded,
    loadAlreadyPosted: async (day) => postedDays.includes(day),
    loadLeaderboard: async () => leaderboard,
    postToChannel: async (channelId, message: SlackMessage) => {
      if (postShouldFail) return { ok: false, error: "slack_ratelimited" };
      posted.push({ channelId, text: message.text });
      return { ok: true, messageTs: `ts-${posted.length}` };
    },
    recordPosted: async (input) => {
      recorded.push(input);
    },
  };
}

function run(options: { now?: Date } = {}) {
  return postDailyLeaderboard({
    now: options.now ?? NOW,
    channelId: CHANNEL,
    deps: fake,
  });
}

beforeEach(() => {
  process.env.SLACK_BOT_TOKEN = "test-token";
  process.env.SLACK_CHANNEL_INVITE_CHANNEL_ID = CHANNEL;
  postedDays = [];
  postShouldFail = false;
  leaderboard = [entry(1), entry(2), entry(3)];
  fake = makeFakeDeps();
});

describe("postDailyLeaderboard", () => {
  test("reports off when the bot or channel is not configured", async () => {
    process.env.SLACK_BOT_TOKEN = "";
    const result = await run();
    expect(result.off).toBe(true);
    expect(result.day).toBe(DAY);
    expect(fake.posted).toHaveLength(0);
    expect(fake.recorded).toHaveLength(0);
  });

  test("posts the leaderboard and records the day", async () => {
    const result = await run();
    expect(result).toEqual({
      off: false,
      posted: true,
      day: DAY,
      entries: 3,
    });
    expect(fake.posted).toHaveLength(1);
    expect(fake.posted[0]?.channelId).toBe(CHANNEL);
    expect(fake.posted[0]?.text).toContain("Daily Streak Leaderboard!!");
    expect(fake.posted[0]?.text).toContain(":first_place_medal: maker-1");
    expect(fake.recorded).toEqual([
      { day: DAY, channelId: CHANNEL, messageTs: "ts-1" },
    ]);
  });

  test("skips a day that was already posted", async () => {
    postedDays = [DAY];
    const result = await run();
    expect(result).toEqual({
      off: false,
      alreadyPosted: true,
      day: DAY,
      entries: 0,
    });
    expect(fake.posted).toHaveLength(0);
    expect(fake.recorded).toHaveLength(0);
  });

  test("does not record a failed post so a re-run retries", async () => {
    postShouldFail = true;
    const result = await run();
    expect(result).toEqual({
      off: false,
      posted: false,
      error: "slack_ratelimited",
      day: DAY,
      entries: 3,
    });
    expect(fake.posted).toHaveLength(0);
    expect(fake.recorded).toHaveLength(0);

    postShouldFail = false;
    const retry = await run();
    expect(retry.posted).toBe(true);
    expect(fake.recorded).toHaveLength(1);
  });

  test("sends nothing when there are no live streaks", async () => {
    leaderboard = [];
    const result = await run();
    expect(result).toEqual({ off: false, day: DAY, entries: 0 });
    expect(fake.posted).toHaveLength(0);
    expect(fake.recorded).toHaveLength(0);
  });
});
