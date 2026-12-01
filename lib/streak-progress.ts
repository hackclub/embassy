import { STREAK_DAY_SECONDS } from "@/lib/daily-streak";

export const streakWindowLabel = "resets at midnight UTC";

export type StreakDayView = {
  dateLabel: string;
  timeLeftLabel: string;
  doneLabel: string;
  remainingLabel: string;
  pct: number;
};

function formatDuration(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

export function secondsUntilUtcMidnight(now: Date): number {
  const nextMidnight = new Date(now);
  nextMidnight.setUTCHours(24, 0, 0, 0);
  return Math.max(
    0,
    Math.floor((nextMidnight.getTime() - now.getTime()) / 1000),
  );
}

export function streakDaysLabel(days: number): string {
  const wholeDays = Number.isFinite(days) ? Math.max(0, Math.floor(days)) : 0;
  return `${wholeDays} ${wholeDays === 1 ? "day" : "days"}`;
}

export function streakDayView(
  doneSeconds: number,
  now: Date,
  targetSeconds: number = STREAK_DAY_SECONDS,
): StreakDayView {
  const done = Number.isFinite(doneSeconds)
    ? Math.max(0, Math.floor(doneSeconds))
    : 0;
  return {
    dateLabel: now.toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }),
    timeLeftLabel: formatDuration(secondsUntilUtcMidnight(now)),
    doneLabel: formatDuration(done),
    remainingLabel: formatDuration(Math.max(0, targetSeconds - done)),
    pct: Math.min(100, Math.round((done / targetSeconds) * 100)),
  };
}
