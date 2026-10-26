import { describe, expect, test } from "bun:test";
import { STREAK_DAY_SECONDS } from "@/lib/daily-streak";
import type { StreakUserSnapshot } from "./streak-events";
import {
  buildCelebrationMessage,
  buildReminderText,
  celebrationCandidates,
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
  }));
}

describe("reminderDue", () => {
  test("fires only once the UTC hour arrives", () => {
    expect(reminderDue(new Date("2026-10-23T17:59:00.000Z"), 18)).toBe(false);
    expect(reminderDue(new Date("2026-10-23T18:00:00.000Z"), 18)).toBe(true);
    expect(reminderDue(NOW, 18)).toBe(false);
  });
});

describe("celebrationCandidates", () => {
  test("celebrates a fully qualified, journaled day with the right streak", () => {
    const byUser = new Map([["u1", days({ 0: HOUR, 1: HOUR, 2: HOUR })]]);
    const journaled = new Map([
      ["u1", new Set(["2026-10-21", "2026-10-22", "2026-10-23"])],
    ]);
    expect(
      celebrationCandidates(snapshots("u1"), byUser, journaled, DAY, new Set()),
    ).toEqual([{ userId: "u1", slackId: "U1", streak: 3, longest: 3 }]);
  });

  test("waits for the journal entry before celebrating", () => {
    const byUser = new Map([["u1", days({ 0: HOUR })]]);
    expect(
      celebrationCandidates(snapshots("u1"), byUser, new Map(), DAY, new Set()),
    ).toEqual([]);
  });

  test("skips short days, already celebrated users and low streaks", () => {
    const short = new Map([["u1", days({ 0: HOUR / 2 })]]);
    const journaled = new Map([["u1", new Set([DAY])]]);
    expect(
      celebrationCandidates(snapshots("u1"), short, journaled, DAY, new Set()),
    ).toEqual([]);
    expect(
      celebrationCandidates(
        snapshots("u1"),
        short,
        journaled,
        DAY,
        new Set(["u1"]),
      ),
    ).toEqual([]);
    const full = new Map([["u1", days({ 0: HOUR })]]);
    expect(
      celebrationCandidates(
        snapshots("u1"),
        full,
        journaled,
        DAY,
        new Set(),
        2,
      ),
    ).toEqual([]);
    expect(
      celebrationCandidates(snapshots("u1"), full, journaled, DAY, new Set(), 1)
        .length,
    ).toBe(1);
  });
});

describe("reminderCandidates", () => {
  test("nudges enabled users who consented and have not qualified", () => {
    const byUser = new Map([["u1", days({ 1: HOUR, 2: HOUR })]]);
    const journaled = new Map([["u1", new Set(["2026-10-21", "2026-10-22"])]]);
    expect(
      reminderCandidates(snapshots("u1"), byUser, journaled, DAY, new Set()),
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
      reminderCandidates(optedOut, byUser, new Map(), DAY, new Set()),
    ).toEqual([]);
    expect(
      reminderCandidates(
        everyone.map((user) => ({ ...user, consentAllowed: false })),
        byUser,
        new Map(),
        DAY,
        new Set(),
      ),
    ).toEqual([]);
    expect(
      reminderCandidates(
        everyone.map((user) => ({ ...user, unreachable: true })),
        byUser,
        new Map(),
        DAY,
        new Set(),
      ),
    ).toEqual([]);
    expect(
      reminderCandidates(
        everyone,
        byUser,
        new Map(),
        DAY,
        new Set(["waiting"]),
      ),
    ).toEqual([]);
    expect(
      reminderCandidates(everyone, byUser, new Map(), DAY, new Set()),
    ).toEqual([{ userId: "waiting", slackId: "WAITING", streak: 0 }]);
  });
});

describe("message builders", () => {
  test("celebrations mention the user and their streak count", () => {
    const message = buildCelebrationMessage("U123", 4, 4);
    expect(message.text).toContain("<@U123>");
    expect(message.text).toContain("4-day streak");
    expect(message.blocks[1]).toEqual({
      type: "section",
      text: {
        type: "mrkdwn",
        text: "That's a **4-day streak**. What are you building this week? 👇",
      },
    });
  });

  test("celebrations call out a personal best only when it beats the streak", () => {
    const message = buildCelebrationMessage("U123", 2, 5);
    expect(message.blocks[1]).toEqual({
      type: "section",
      text: {
        type: "mrkdwn",
        text: "That's a **2-day streak** (best 5). What are you building this week? 👇",
      },
    });
  });

  test("reminders name the day at stake and link the dashboard", () => {
    expect(buildReminderText(4, "https://embassy.example")).toBe(
      "⏰ keep your 4-day streak alive: log 1h across your claimed Hackatime projects and add a journal entry before midnight UTC. https://embassy.example/me",
    );
    expect(buildReminderText(0, "https://embassy.example")).toContain(
      "start day one of your streak today",
    );
  });
});
