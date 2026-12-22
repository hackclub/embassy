import { beforeEach, describe, expect, test } from "bun:test";
import { STREAK_DAY_SECONDS } from "@/lib/daily-streak";
import type { StreakUserSnapshot } from "../streak-events";
import type {
  RunStreakEventsOptions,
  StreakEventsDeps,
} from "./streak-events.service";
import { runStreakEvents } from "./streak-events.service";

const HOUR = STREAK_DAY_SECONDS;
const NOW = new Date("2026-10-23T12:00:00.000Z");
const NOW_LATE = new Date("2026-10-23T19:00:00.000Z");

function days(offsetKeys: Record<number, number>): Map<string, number> {
  const out = new Map<string, number>();
  for (const [offset, seconds] of Object.entries(offsetKeys)) {
    out.set(`2026-10-${String(23 - Number(offset)).padStart(2, "0")}`, seconds);
  }
  return out;
}

function snapshots(...ids: string[]): StreakUserSnapshot[] {
  return ids.map((id) => ({
    id,
    slackId: id.toUpperCase(),
    remindersEnabled: true,
    consentAllowed: true,
    unreachable: false,
    celebrateInSlack: true,
    banned: false,
  }));
}

type FakeDeps = StreakEventsDeps & {
  queuedDms: Array<{ slackId: string; message: string }>;
  shoutouts: Array<{
    dedupeKey: string;
    userId: string;
    streak: number;
    personalBest: boolean;
  }>;
  reminderRows: Array<{
    userId: string;
    day: string;
    status: string;
    errorCode: string | null;
  }>;
};

let users: StreakUserSnapshot[];
let byUser: Map<string, Map<string, number>>;
let frozen: Map<string, Set<string>>;
let enqueueShouldFail = false;
let fake: FakeDeps;

function makeFakeDeps(): FakeDeps {
  const shoutouts: FakeDeps["shoutouts"] = [];
  const reminders: FakeDeps["reminderRows"] = [];
  const queuedDms: FakeDeps["queuedDms"] = [];
  return {
    queuedDms,
    shoutouts,
    reminderRows: reminders,
    loadUsers: async () => users,
    loadSeconds: async () => byUser,
    loadReminded: async (day) =>
      new Set(
        reminders.filter((row) => row.day === day).map((row) => row.userId),
      ),
    loadFrozen: async () => ({ frozen, stampBalances: new Map() }),
    loadStamps: async () => new Map(),
    recordFreeze: async () => {},
    removeFreeze: async () => {},
    purchaseFreeze: async () => ({ success: true }),
    enqueueCelebration: async (input) => {
      if (enqueueShouldFail) throw new Error("db down");
      if (shoutouts.some((row) => row.dedupeKey === input.dedupeKey)) {
        return false;
      }
      shoutouts.push(input);
      return true;
    },
    queueReminder: async (input) => {
      queuedDms.push(input);
      return { ok: true };
    },
    recordReminder: async (input) => {
      if (
        reminders.some(
          (row) => row.userId === input.userId && row.day === input.day,
        )
      ) {
        return false;
      }
      reminders.push({
        userId: input.userId,
        day: input.day,
        status: input.status,
        errorCode: input.errorCode ?? null,
      });
      return true;
    },
  };
}

function run(options: Omit<RunStreakEventsOptions, "deps"> = {}) {
  return runStreakEvents({ ...options, deps: fake });
}

beforeEach(() => {
  process.env.SLACK_BOT_TOKEN = "test-token";
  users = [];
  byUser = new Map();
  frozen = new Map();
  enqueueShouldFail = false;
  fake = makeFakeDeps();
});

describe("runStreakEvents", () => {
  test("queues a milestone once per run", async () => {
    users = snapshots("u1", "u2");
    byUser = new Map([
      ["u1", days({ 0: HOUR, 1: HOUR, 2: HOUR })],
      ["u2", days({ 0: HOUR, 1: HOUR })],
    ]);

    const first = await run({ now: NOW, utcHour: 18, channelId: "C123" });
    expect(first.celebrations).toEqual({ queued: 1, failed: 0, skipped: 0 });
    expect(fake.shoutouts).toEqual([
      {
        dedupeKey: "streak:u1:2026-10-21:3",
        userId: "u1",
        streak: 3,
        personalBest: false,
      },
    ]);

    const second = await run({ now: NOW, utcHour: 18, channelId: "C123" });
    expect(second.celebrations).toEqual({ queued: 0, failed: 0, skipped: 1 });
    expect(fake.shoutouts).toHaveLength(1);
  });

  test("queues the same milestone again in a new run", async () => {
    users = snapshots("u1");
    byUser = new Map([["u1", days({ 4: HOUR, 5: HOUR, 6: HOUR })]]);
    await run({
      now: new Date("2026-10-19T12:00:00.000Z"),
      utcHour: 18,
      channelId: "C123",
    });
    byUser = new Map([
      ["u1", days({ 0: HOUR, 1: HOUR, 2: HOUR, 4: HOUR, 5: HOUR, 6: HOUR })],
    ]);
    await run({ now: NOW, utcHour: 18, channelId: "C123" });

    expect(fake.shoutouts.map((row) => row.dedupeKey)).toEqual([
      "streak:u1:2026-10-17:3",
      "streak:u1:2026-10-21:3",
    ]);
  });

  test("keeps the key when a freeze bridges a day", async () => {
    users = snapshots("u1");
    byUser = new Map([["u1", days({ 1: HOUR, 3: HOUR, 4: HOUR })]]);
    frozen = new Map([["u1", new Set(["2026-10-21"])]]);
    await run({ now: NOW, utcHour: 18, channelId: "C123" });

    expect(fake.shoutouts.map((row) => row.dedupeKey)).toEqual([
      "streak:u1:2026-10-19:3",
    ]);
  });

  test("queues nothing without a channel", async () => {
    users = snapshots("u1");
    byUser = new Map([["u1", days({ 0: HOUR, 1: HOUR, 2: HOUR })]]);
    await run({ now: NOW, utcHour: 18, channelId: "" });
    expect(fake.shoutouts).toHaveLength(0);
  });

  test("still sends reminders when queuing a celebration fails", async () => {
    users = snapshots("u1");
    byUser = new Map([["u1", days({ 1: HOUR, 2: HOUR, 3: HOUR })]]);
    enqueueShouldFail = true;

    const result = await run({ now: NOW_LATE, utcHour: 18, channelId: "C123" });
    expect(result.celebrations.failed).toBe(1);
    expect(result.reminders.queued).toBe(1);
  });

  test("leaves reminders alone for opted-out and banned users", async () => {
    users = snapshots("u1").map((user) => ({
      ...user,
      celebrateInSlack: false,
      banned: true,
    }));
    byUser = new Map([["u1", days({ 1: HOUR, 2: HOUR, 3: HOUR })]]);

    const result = await run({ now: NOW_LATE, utcHour: 18, channelId: "C123" });
    expect(fake.shoutouts).toHaveLength(0);
    expect(result.reminders.queued).toBe(1);
  });

  test("queues reminder DMs only once it is due, for opted-in qualifying users", async () => {
    users = [
      ...snapshots("u1"),
      ...snapshots("u2"),
      ...snapshots("u3").map((user) => ({ ...user, consentAllowed: false })),
    ];
    byUser = new Map([
      ["u1", days({ 0: HOUR, 1: HOUR, 2: HOUR })],
      ["u2", days({ 1: HOUR, 2: HOUR })],
      ["u3", days({ 1: HOUR, 2: HOUR })],
    ]);

    const early = await run({ now: NOW, utcHour: 18, channelId: "C123" });
    expect(early.reminders.due).toBe(false);
    expect(fake.queuedDms).toHaveLength(0);

    const late = await run({ now: NOW_LATE, utcHour: 18, channelId: "C123" });
    expect(late.reminders).toEqual({
      due: true,
      queued: 1,
      failed: 0,
      skipped: 0,
    });
    expect(fake.queuedDms).toHaveLength(1);
    expect(fake.queuedDms[0]?.slackId).toBe("U2");
    expect(fake.queuedDms[0]?.message).toContain(
      "keep your 2-day streak alive",
    );

    const again = await run({ now: NOW_LATE, utcHour: 18, channelId: "C123" });
    expect(again.reminders).toEqual({
      due: true,
      queued: 0,
      failed: 0,
      skipped: 0,
    });
    expect(fake.queuedDms).toHaveLength(1);
  });

  test("refuses to queue localhost links in production", async () => {
    const env = process.env as Record<string, string | undefined>;
    const previousNodeEnv = env.NODE_ENV;
    const previousAuthUrl = env.AUTH_URL;
    env.NODE_ENV = "production";
    env.AUTH_URL = "http://localhost:3000";
    try {
      users = snapshots("u1");
      byUser = new Map([["u1", days({ 1: HOUR })]]);

      await expect(
        run({ now: NOW_LATE, utcHour: 18, channelId: "C123" }),
      ).rejects.toThrow("AUTH_URL");
      expect(fake.queuedDms).toHaveLength(0);
    } finally {
      if (previousNodeEnv === undefined) delete env.NODE_ENV;
      else env.NODE_ENV = previousNodeEnv;
      if (previousAuthUrl === undefined) delete env.AUTH_URL;
      else env.AUTH_URL = previousAuthUrl;
    }
  });

  test("reports Slack being off without touching the outside world", async () => {
    process.env.SLACK_BOT_TOKEN = "";
    const result = await run({ now: NOW, utcHour: 18, channelId: "C123" });
    expect(result.off).toBe(true);
    expect(result.celebrations).toEqual({ queued: 0, failed: 0, skipped: 0 });
    expect(fake.shoutouts).toHaveLength(0);
    expect(fake.queuedDms).toHaveLength(0);
  });
});
