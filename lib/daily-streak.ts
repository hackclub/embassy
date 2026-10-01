export const STREAK_DAY_SECONDS = 3600;

/** `YYYY-MM-DD` in UTC. */
export function dayKeyUTC(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The UTC day keys for the last `n` days, newest first. */
export function recentDayKeys(now: Date, n: number): string[] {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(now);
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() - i);
    return dayKeyUTC(d);
  });
}

function shiftDayKey(dayKey: string, byDays: number): string {
  const d = new Date(`${dayKey}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + byDays);
  return dayKeyUTC(d);
}

/** Day keys on which the maker cleared the bar. */
export function qualifyingDays(
  secondsByDay: ReadonlyMap<string, number>,
  threshold: number = STREAK_DAY_SECONDS,
): Set<string> {
  const out = new Set<string>();
  for (const [day, seconds] of secondsByDay) {
    // NaN/negative can't happen from SUM, but a bad row must not qualify.
    if (Number.isFinite(seconds) && seconds >= threshold) out.add(day);
  }
  return out;
}

/** Consecutive qualifying days through today (yesterday counts if today is empty). */
export function currentStreak(
  qualifying: ReadonlySet<string>,
  todayKey: string,
): number {
  let cursor = qualifying.has(todayKey) ? todayKey : shiftDayKey(todayKey, -1);
  let streak = 0;
  while (qualifying.has(cursor)) {
    streak++;
    cursor = shiftDayKey(cursor, -1);
  }
  return streak;
}

/** Longest run of consecutive qualifying days anywhere in the set. */
export function longestStreak(qualifying: ReadonlySet<string>): number {
  const days = [...qualifying].sort();
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const day of days) {
    run = prev !== null && shiftDayKey(prev, 1) === day ? run + 1 : 1;
    if (run > best) best = run;
    prev = day;
  }
  return best;
}

export type StreakSummary = {
  /** Consecutive qualifying days through today (or yesterday). */
  current: number;
  /** Best run ever. */
  longest: number;
  /** How many days have ever cleared the bar. */
  totalDays: number;
  /** Journaled seconds across all qualifying days. */
  totalSeconds: number;
};

export function summariseStreak(
  secondsByDay: ReadonlyMap<string, number>,
  todayKey: string,
  threshold: number = STREAK_DAY_SECONDS,
): StreakSummary {
  const qualifying = qualifyingDays(secondsByDay, threshold);
  let totalSeconds = 0;
  for (const day of qualifying) totalSeconds += secondsByDay.get(day) ?? 0;
  return {
    current: currentStreak(qualifying, todayKey),
    longest: longestStreak(qualifying),
    totalDays: qualifying.size,
    totalSeconds,
  };
}
