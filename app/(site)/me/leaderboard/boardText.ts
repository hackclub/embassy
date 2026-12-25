import { STREAK_DAY_SECONDS } from "@/lib/daily-streak";

export const YOUR_PLACE = "your-place";

// null once today is kept, by an hour of coding or by a freeze
export function minutesToGo(
  todaySeconds: number,
  days: string,
): number | null {
  if (todaySeconds >= STREAK_DAY_SECONDS || /[cf]$/.test(days)) return null;
  return Math.ceil((STREAK_DAY_SECONDS - todaySeconds) / 60);
}

export function timeLeftText(seconds: number): string {
  const minutes = Math.max(0, Math.ceil(seconds / 60));
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}
