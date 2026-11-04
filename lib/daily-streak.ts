export const STREAK_DAY_SECONDS = 3600;

export function dayKeyUTC(date: Date): string {
  return date.toISOString().slice(0, 10);
}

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

export function qualifyingDays(
  secondsByDay: ReadonlyMap<string, number>,
  threshold: number = STREAK_DAY_SECONDS,
  journaledDays?: ReadonlySet<string>,
): Set<string> {
  const out = new Set<string>();
  for (const [day, seconds] of secondsByDay) {
    if (
      Number.isFinite(seconds) &&
      seconds >= threshold &&
      (!journaledDays || journaledDays.has(day))
    ) {
      out.add(day);
    }
  }
  return out;
}

export function currentStreak(
  qualifying: ReadonlySet<string>,
  todayKey: string,
  frozenDays?: ReadonlySet<string>,
  autoFreezeDays?: ReadonlySet<string>,
): number {
  // Track which auto-freeze days have been used during this streak calculation
  const usedAutoFreezes = new Set<string>();
  let cursor = qualifying.has(todayKey) ? todayKey : shiftDayKey(todayKey, -1);
  let streak = 0;
  while (
    qualifying.has(cursor) ||
    (autoFreezeDays && !usedAutoFreezes.has(cursor))
  ) {
    if (frozenDays?.has(cursor)) {
      // Regular frozen day - skip it
      cursor = shiftDayKey(cursor, -1);
      continue;
    }
    if (
      autoFreezeDays &&
      !usedAutoFreezes.has(cursor) &&
      !frozenDays?.has(cursor)
    ) {
      // Auto-freeze available for this day - use it and mark as used
      usedAutoFreezes.add(cursor);
      streak++;
      cursor = shiftDayKey(cursor, -1);
      continue;
    }
    if (!qualifying.has(cursor)) {
      // No qualifying data and no auto-freeze available - streak breaks
      break;
    }
    // Regular qualifying day
    streak++;
    cursor = shiftDayKey(cursor, -1);
  }
  return streak;
}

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
  current: number;
  longest: number;
  totalDays: number;
  totalSeconds: number;
};

export function summariseStreak(
  secondsByDay: ReadonlyMap<string, number>,
  todayKey: string,
  threshold: number = STREAK_DAY_SECONDS,
  journaledDays?: ReadonlySet<string>,
  frozenDays?: ReadonlySet<string>,
): StreakSummary {
  const qualifying = qualifyingDays(secondsByDay, threshold, journaledDays);
  let totalSeconds = 0;
  for (const day of qualifying) totalSeconds += secondsByDay.get(day) ?? 0;
  return {
    current: currentStreak(qualifying, todayKey, frozenDays),
    longest: longestStreak(qualifying),
    totalDays: qualifying.size,
    totalSeconds,
  };
}
