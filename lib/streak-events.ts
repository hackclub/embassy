import {
  STREAK_DAY_SECONDS,
  dayKeyUTC,
  qualifyingDays,
  summariseStreak,
} from "@/lib/daily-streak";
import { getBaseUrl } from "@/lib/base-url";

export type StreakUserSnapshot = {
  id: string;
  slackId: string;
  remindersEnabled: boolean;
  consentAllowed: boolean;
  unreachable: boolean;
  celebrateInSlack: boolean;
  banned: boolean;
};

export type CelebrationCandidate = {
  userId: string;
  slackId: string;
  streak: number;
  personalBest: boolean;
  dedupeKey: string;
};

export type ReminderCandidate = {
  userId: string;
  slackId: string;
  streak: number;
};

export type StreakEventsResult = {
  off: boolean;
  celebrations: { queued: number; failed: number; skipped: number };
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

export function isStreakMilestone(streak: number): boolean {
  if ([3, 5, 7, 14, 30, 50, 100].includes(streak)) return true;
  return streak > 100 && streak % 50 === 0;
}

export type StreakRun = {
  length: number;
  firstDay: string;
  personalBest: boolean;
};

function shiftDay(day: string, byDays: number): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + byDays);
  return dayKeyUTC(date);
}

// same rules as currentStreak: a frozen day bridges a gap without counting
export function latestStreakRun(
  secondsByDay: ReadonlyMap<string, number>,
  today: string,
  frozenDays: ReadonlySet<string> = new Set(),
  threshold: number = STREAK_DAY_SECONDS,
): StreakRun | null {
  const qualifying = qualifyingDays(secondsByDay, threshold);
  const days = [...new Set([...qualifying, ...frozenDays])]
    .filter((day) => day <= today)
    .sort();
  const runs: { days: string[]; end: string }[] = [];
  for (const day of days) {
    let run = runs.at(-1);
    if (!run || shiftDay(run.end, 1) !== day) {
      run = { days: [], end: day };
      runs.push(run);
    }
    run.end = day;
    if (!frozenDays.has(day)) run.days.push(day);
  }

  const yesterday = shiftDay(today, -1);
  const latest = runs.at(-1);
  // a run that only freezes have kept open has nothing new to celebrate
  if (!latest || (latest.days.at(-1) ?? "") < yesterday) return null;

  const earlier = runs.slice(0, -1).map((run) => run.days.length);
  const best = Math.max(0, ...earlier);
  return {
    length: latest.days.length,
    firstDay: latest.days[0]!,
    personalBest: best > 0 && latest.days.length > best,
  };
}

export function celebrationCandidates(
  users: ReadonlyArray<StreakUserSnapshot>,
  byUser: ReadonlyMap<string, ReadonlyMap<string, number>>,
  today: string,
  alreadyFrozen: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
  threshold: number = STREAK_DAY_SECONDS,
): CelebrationCandidate[] {
  const out: CelebrationCandidate[] = [];
  for (const user of users) {
    if (!user.slackId || !user.celebrateInSlack || user.banned) continue;
    const run = latestStreakRun(
      byUser.get(user.id) ?? new Map(),
      today,
      alreadyFrozen.get(user.id),
      threshold,
    );
    if (!run || !isStreakMilestone(run.length)) continue;
    out.push({
      userId: user.id,
      slackId: user.slackId,
      streak: run.length,
      personalBest: run.personalBest,
      dedupeKey: `streak:${user.id}:${run.firstDay}:${run.length}`,
    });
  }
  return out;
}

export function reminderCandidates(
  users: ReadonlyArray<StreakUserSnapshot>,
  byUser: ReadonlyMap<string, ReadonlyMap<string, number>>,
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
      userFrozenDays,
    ).current;
    out.push({ userId: user.id, slackId: user.slackId, streak });
  }
  return out;
}

export function buildReminderText(
  streak: number,
  baseUrl = getBaseUrl(),
): string {
  const ask =
    streak > 0
      ? `keep your ${streak}-day streak alive`
      : "start day one of your streak today";
  return `⏰ ${ask}: log 1h across your claimed Hackatime projects before midnight UTC. ${baseUrl}/me`;
}
