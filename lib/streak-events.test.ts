import { describe, expect, test } from "bun:test";
import { STREAK_DAY_SECONDS } from "@/lib/daily-streak";
import type { StreakUserSnapshot } from "./streak-events";
import {
  buildReminderText,
  celebrationCandidates,
  isStreakMilestone,
  latestStreakRun,
  reminderCandidates,
  reminderDue,
} from "./streak-events";

const HOUR = STREAK_DAY_SECONDS;
const DAY = "2026-10-23";
const NOW = new Date("2026-10-23T12:00:00.000Z");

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

describe("reminderDue", () => {
  test("fires only once the UTC hour arrives", () => {
    expect(reminderDue(new Date("2026-10-23T17:59:00.000Z"), 18)).toBe(false);
    expect(reminderDue(new Date("2026-10-23T18:00:00.000Z"), 18)).toBe(true);
    expect(reminderDue(NOW, 18)).toBe(false);
  });
});

describe("isStreakMilestone", () => {
  test("is true only at the milestones, then every 50", () => {
    const hits = Array.from({ length: 251 }, (_, streak) => streak).filter(
      isStreakMilestone,
    );
    expect(hits).toEqual([3, 5, 7, 14, 30, 50, 100, 150, 200, 250]);
  });
});

describe("latestStreakRun", () => {
  test("uses the run ending yesterday when today is not qualified", () => {
    const run = latestStreakRun(days({ 1: HOUR, 2: HOUR, 3: HOUR }), DAY);
    expect(run).toEqual({
      length: 3,
      firstDay: "2026-10-20",
      personalBest: false,
    });
    expect(latestStreakRun(days({ 2: HOUR, 3: HOUR }), DAY)).toBeNull();
  });

  test("bridges a frozen day without counting it or moving the start", () => {
    const seconds = days({ 0: HOUR, 2: HOUR, 3: HOUR });
    expect(latestStreakRun(seconds, DAY, new Set(["2026-10-22"]))).toEqual({
      length: 3,
      firstDay: "2026-10-20",
      personalBest: false,
    });
    expect(latestStreakRun(seconds, DAY)?.length).toBe(1);
  });

  test("ignores a run that only freezes have kept open", () => {
    const seconds = days({ 2: HOUR, 3: HOUR, 4: HOUR });
    expect(
      latestStreakRun(seconds, DAY, new Set(["2026-10-22"])),
    ).toBeNull();
  });

  test("calls a personal best only when it beats an earlier run", () => {
    const beats = days({ 0: HOUR, 1: HOUR, 2: HOUR, 5: HOUR, 6: HOUR });
    expect(latestStreakRun(beats, DAY)?.personalBest).toBe(true);
    const ties = days({ 0: HOUR, 1: HOUR, 5: HOUR, 6: HOUR });
    expect(latestStreakRun(ties, DAY)?.personalBest).toBe(false);
    expect(latestStreakRun(days({ 0: HOUR }), DAY)?.personalBest).toBe(false);
  });
});

describe("celebrationCandidates", () => {
  const byUser = new Map([["u1", days({ 0: HOUR, 1: HOUR, 2: HOUR })]]);

  test("keys a milestone to the first day of its run", () => {
    expect(celebrationCandidates(snapshots("u1"), byUser, DAY)).toEqual([
      {
        userId: "u1",
        slackId: "U1",
        streak: 3,
        personalBest: false,
        dedupeKey: "streak:u1:2026-10-21:3",
      },
    ]);
  });

  test("skips opted-out, banned and unlinked users and non-milestones", () => {
    for (const change of [
      { celebrateInSlack: false },
      { banned: true },
      { slackId: "" },
    ]) {
      const users = snapshots("u1").map((user) => ({ ...user, ...change }));
      expect(celebrationCandidates(users, byUser, DAY)).toEqual([]);
    }
    const two = new Map([["u1", days({ 0: HOUR, 1: HOUR })]]);
    expect(celebrationCandidates(snapshots("u1"), two, DAY)).toEqual([]);
  });
});

describe("reminderCandidates", () => {
  test("nudges enabled users who consented and have not qualified", () => {
    const byUser = new Map([["u1", days({ 1: HOUR, 2: HOUR })]]);
    expect(
      reminderCandidates(snapshots("u1"), byUser, DAY, new Set()),
    ).toEqual([{ userId: "u1", slackId: "U1", streak: 2 }]);
  });

  test("leaves qualified, opted-out, unconsenting, unreachable and reminded users alone", () => {
    const byUser = new Map([
      ["done", days({ 0: HOUR })],
      ["waiting", days({})],
    ]);
    const everyone = snapshots("waiting", "done");
    const optedOut = everyone.map((user) =>
      user.id === "waiting" ? { ...user, remindersEnabled: false } : user,
    );
    expect(
      reminderCandidates(optedOut, byUser, DAY, new Set()),
    ).toEqual([]);
    expect(
      reminderCandidates(
        everyone.map((user) => ({ ...user, consentAllowed: false })),
        byUser,
        DAY,
        new Set(),
      ),
    ).toEqual([]);
    expect(
      reminderCandidates(
        everyone.map((user) => ({ ...user, unreachable: true })),
        byUser,
        DAY,
        new Set(),
      ),
    ).toEqual([]);
    expect(
      reminderCandidates(
        everyone,
        byUser,
        DAY,
        new Set(["waiting"]),
      ),
    ).toEqual([]);
    expect(
      reminderCandidates(everyone, byUser, DAY, new Set()),
    ).toEqual([{ userId: "waiting", slackId: "WAITING", streak: 0 }]);
  });
});

describe("message builders", () => {
  test("reminders name the day at stake and link the dashboard", () => {
    expect(buildReminderText(4, "https://embassy.example")).toBe(
      "⏰ keep your 4-day streak alive: log 1h across your claimed Hackatime projects before midnight UTC. https://embassy.example/me",
    );
    expect(buildReminderText(0, "https://embassy.example")).toContain(
      "start day one of your streak today",
    );
  });
});
