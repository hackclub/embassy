import { STREAK_DAY_SECONDS, summariseStreak } from "@/lib/daily-streak";
import { getBaseUrl } from "@/lib/base-url";
import type { SlackMessage } from "@/lib/slack";

export type StreakUserSnapshot = {
  id: string;
  slackId: string;
  remindersEnabled: boolean;
  consentAllowed: boolean;
  unreachable: boolean;
};

export type CelebrationCandidate = {
  userId: string;
  slackId: string;
  streak: number;
  longest: number;
};

export type ReminderCandidate = {
  userId: string;
  slackId: string;
  streak: number;
};

export type StreakEventsResult = {
  off: boolean;
  celebrations: { posted: number; failed: number; skipped: number };
  reminders: { due: boolean; queued: number; failed: number; skipped: number };
};

export function reminderDue(now: Date, utcHour: number): boolean {
  return now.getUTCHours() >= utcHour;
}

export type FreezeCandidate = {
  userId: string;
  slackId: string;
  day: string;
};

export function freezeCandidates(
  users: ReadonlyArray<StreakUserSnapshot>,
  alreadyFrozen: ReadonlySet<{ userId: string; day: string }>,
  today: string,
): FreezeCandidate[] {
  const out: FreezeCandidate[] = [];
  for (const user of users) {
    if (alreadyFrozen.has({ userId: user.id, day: today })) continue;
    const secondsByDay = new Map(); // would be loaded from service
    if ((secondsByDay.get(today) ?? 0) < STREAK_DAY_SECONDS) continue;
    out.push({
      userId: user.id,
      slackId: user.slackId,
      day: today,
    });
  }
  return out;
}

export function celebrationCandidates(
  users: ReadonlyArray<StreakUserSnapshot>,
  byUser: ReadonlyMap<string, ReadonlyMap<string, number>>,
  journaled: ReadonlyMap<string, ReadonlySet<string>>,
  today: string,
  alreadyCelebrated: ReadonlySet<string>,
  minStreak: number = 1,
  threshold: number = STREAK_DAY_SECONDS,
  alreadyFrozen: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
  stampBalances: ReadonlyMap<string, number> = new Map(),
): CelebrationCandidate[] {
  const out: CelebrationCandidate[] = [];
  for (const user of users) {
    if (alreadyCelebrated.has(user.id)) continue;
    const userFrozenDays = alreadyFrozen.get(user.id) ?? new Set();
    const secondsByDay = byUser.get(user.id);
    if ((secondsByDay?.get(today) ?? 0) < threshold) continue;
    const userJournaled = journaled.get(user.id);
    if (!userJournaled?.has(today)) continue;
    const summary = summariseStreak(
      secondsByDay ?? new Map(),
      today,
      threshold,
      userJournaled,
      userFrozenDays,
    );
    if (summary.current < minStreak) continue;
    out.push({
      userId: user.id,
      slackId: user.slackId,
      streak: summary.current,
      longest: summary.longest,
    });
  }
  return out;
}

export function reminderCandidates(
  users: ReadonlyArray<StreakUserSnapshot>,
  byUser: ReadonlyMap<string, ReadonlyMap<string, number>>,
  journaled: ReadonlyMap<string, ReadonlySet<string>>,
  today: string,
  alreadyReminded: ReadonlySet<string>,
  threshold: number = STREAK_DAY_SECONDS,
  alreadyFrozen: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
  stampBalances: ReadonlyMap<string, number> = new Map(),
): ReminderCandidate[] {
  const out: ReminderCandidate[] = [];
  for (const user of users) {
    if (!user.remindersEnabled) continue;
    if (!user.consentAllowed) continue;
    if (user.unreachable) continue;
    if (alreadyReminded.has(user.id)) continue;
    const userFrozenDays = alreadyFrozen.get(user.id) ?? new Set();
    const secondsByDay = byUser.get(user.id) ?? new Map();
    if ((secondsByDay.get(today) ?? 0) >= threshold) continue;
    const streak = summariseStreak(
      secondsByDay,
      today,
      threshold,
      journaled.get(user.id),
      userFrozenDays,
    ).current;
    out.push({ userId: user.id, slackId: user.slackId, streak });
  }
  return out;
}

export function buildCelebrationMessage(
  slackId: string,
  streak: number,
  longest: number,
): SlackMessage {
  const streakLine =
    streak > 1 && longest > streak
      ? `That's a **${streak}-day streak** (best ${longest}).`
      : `That's a **${streak}-day streak**.`;
  return {
    text: `Yay! <@${slackId}> logged 1h of work today and is on a ${streak}-day streak!`,
    blocks: [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `Yay <@${slackId}>! Today's 1h is done 🎉`,
        },
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `${streakLine} What are you building this week? 👇`,
        },
      },
    ],
  };
}

export function buildReminderText(
  streak: number,
  baseUrl = getBaseUrl(),
): string {
  const ask =
    streak > 0
      ? `keep your ${streak}-day streak alive`
      : "start day one of your streak today";
  return `⏰ ${ask}: log 1h across your claimed Hackatime projects and add a journal entry before midnight UTC. ${baseUrl}/me`;
}
