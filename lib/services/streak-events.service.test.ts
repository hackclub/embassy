import { beforeEach, describe, expect, test } from "bun:test";
import { STREAK_DAY_SECONDS } from "@/lib/daily-streak";
import type { StreakUserSnapshot } from "../streak-events";
import type {
  RunStreakEventsOptions,
  StreakEventsDeps,
} from "./streak-events.service";
import { runStreakEvents } from "./streak-events.service";

const HOUR = STREAK_DAY_SECONDS;
const DAY = "2026-10-23";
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
  }));
}

type FakeDeps = StreakEventsDeps & {
  postedMessages: Array<{ channelId: string; text: string }>;
  queuedDms: Array<{ slackId: string; message: string }>;
  celebrationRows: Array<{
    userId: string;
    day: string;
    status: string;
    streak: number;
    messageTs: string | null;
    errorCode: string | null;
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
let journaled: Map<string, Set<string>>;
let postShouldFail = false;
let fake: FakeDeps;

function makeFakeDeps(): FakeDeps {
  const rows: FakeDeps["celebrationRows"] = [];
  const reminders: FakeDeps["reminderRows"] = [];
  const postedMessages: FakeDeps["postedMessages"] = [];
  const queuedDms: FakeDeps["queuedDms"] = [];
  return {
    postedMessages,
    queuedDms,
    celebrationRows: rows,
    reminderRows: reminders,
    loadUsers: async () => users,
    loadSeconds: async () => byUser,
    loadJournaled: async () => journaled,
    loadCelebrated: async (day) =>
      new Set(
        rows
          .filter(
            (row) =>
              row.day === day &&
              (row.status === "QUEUED" || row.status === "SENT"),
          )
          .map((row) => row.userId),
      ),
    loadReminded: async (day) =>
      new Set(
        reminders.filter((row) => row.day === day).map((row) => row.userId),
      ),
    loadFrozen: async () => ({ frozen: new Map(), stampBalances: new Map() }),
    loadStamps: async () => new Map(),
    recordFreeze: async () => {},
    removeFreeze: async () => {},
    purchaseFreeze: async () => ({ success: true }),
    postCelebration: async (channelId, message) => {
      if (postShouldFail) return { ok: false, error: "slack_ratelimited" };
      postedMessages.push({ channelId, text: message.text });
      return { ok: true, messageTs: `ts-${postedMessages.length}` };
    },
    recordCelebration: async (input) => {
      const existing = rows.findIndex(
        (row) => row.userId === input.userId && row.day === input.day,
      );
      const record = {
        userId: input.userId,
        day: input.day,
        streak: input.streak,
        status: input.status,
        messageTs: input.messageTs ?? null,
        errorCode: input.errorCode ?? null,
      };
      if (existing >= 0) rows[existing] = record;
      else rows.push(record);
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
  journaled = new Map();
  postShouldFail = false;
  fake = makeFakeDeps();
});

describe("runStreakEvents", () => {
  test("posts celebrations once per qualified user per day", async () => {
    users = snapshots("u1", "u2");
    byUser = new Map([
      ["u1", days({ 0: HOUR, 1: HOUR, 2: HOUR })],
      ["u2", days({ 1: HOUR, 2: HOUR })],
    ]);
    journaled = new Map([
      ["u1", new Set(["2026-10-21", "2026-10-22", "2026-10-23"])],
      ["u2", new Set(["2026-10-22"])],
    ]);

    const first = await run({ now: NOW, utcHour: 18, channelId: "C123" });
    expect(first.celebrations).toEqual({ posted: 1, failed: 0, skipped: 0 });
    expect(fake.postedMessages).toHaveLength(1);
    expect(fake.postedMessages[0]?.text).toContain("U1");
    expect(fake.postedMessages[0]?.channelId).toBe("C123");
    expect(fake.celebrationRows).toHaveLength(1);
    expect(fake.celebrationRows[0]?.status).toBe("SENT");

    const second = await run({ now: NOW, utcHour: 18, channelId: "C123" });
    expect(second.celebrations.posted).toBe(0);
    expect(fake.postedMessages).toHaveLength(1);
  });

  test("retries a failed celebration on a later run", async () => {
    users = snapshots("u1");
    byUser = new Map([["u1", days({ 0: HOUR })]]);
    journaled = new Map([["u1", new Set([DAY])]]);

    postShouldFail = true;
    const first = await run({ now: NOW, utcHour: 18, channelId: "C123" });
    expect(first.celebrations).toEqual({ posted: 0, failed: 1, skipped: 0 });
    expect(fake.celebrationRows[0]?.status).toBe("FAILED");

    postShouldFail = false;
    const second = await run({ now: NOW, utcHour: 18, channelId: "C123" });
    expect(second.celebrations).toEqual({ posted: 1, failed: 0, skipped: 0 });
    expect(fake.celebrationRows[0]?.status).toBe("SENT");
    expect(fake.postedMessages).toHaveLength(1);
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
    journaled = new Map([
      ["u1", new Set(["2026-10-21", "2026-10-22", "2026-10-23"])],
      ["u2", new Set(["2026-10-21", "2026-10-22"])],
      ["u3", new Set(["2026-10-21", "2026-10-22"])],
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
      journaled = new Map([["u1", new Set(["2026-10-22"])]]);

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

  test("caps the number of channel posts per run", async () => {
    users = snapshots("u1", "u2", "u3");
    byUser = new Map(["u1", "u2", "u3"].map((id) => [id, days({ 0: HOUR })]));
    journaled = new Map(["u1", "u2", "u3"].map((id) => [id, new Set([DAY])]));

    const result = await run({
      now: NOW,
      utcHour: 18,
      channelId: "C123",
      maxCelebrations: 2,
    });
    expect(result.celebrations).toEqual({ posted: 2, failed: 0, skipped: 1 });
    expect(fake.postedMessages).toHaveLength(2);
  });

  test("reports Slack being off without touching the outside world", async () => {
    process.env.SLACK_BOT_TOKEN = "";
    const result = await run({ now: NOW, utcHour: 18, channelId: "C123" });
    expect(result.off).toBe(true);
    expect(result.celebrations).toEqual({ posted: 0, failed: 0, skipped: 0 });
    expect(fake.postedMessages).toHaveLength(0);
    expect(fake.queuedDms).toHaveLength(0);
  });
});
