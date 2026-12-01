import { STREAK_DAY_SECONDS, recentDayKeys } from "@/lib/daily-streak";

export type StreakDayState = "met" | "frozen" | "today" | "missed";

export type StreakDay = { dayKey: string; state: StreakDayState };

export function buildStreakWeek(
  secondsByDay: ReadonlyMap<string, number>,
  frozenDays: ReadonlySet<string>,
  now: Date,
  threshold: number = STREAK_DAY_SECONDS,
): StreakDay[] {
  const [todayKey] = recentDayKeys(now, 1);
  return recentDayKeys(now, 7)
    .reverse()
    .map((dayKey) => {
      if ((secondsByDay.get(dayKey) ?? 0) >= threshold) {
        return { dayKey, state: "met" };
      }
      if (frozenDays.has(dayKey)) return { dayKey, state: "frozen" };
      return { dayKey, state: dayKey === todayKey ? "today" : "missed" };
    });
}
