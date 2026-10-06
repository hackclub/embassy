import { CREDITS_PER_HOUR, MAX_REVIEWABLE_HOURS } from "@/lib/constants";

export function creditsForHours(hours: number | null): number {
  if (hours === null) return 0;
  if (!Number.isFinite(hours)) return 0;
  if (hours <= 0) return 0;
  if (hours > MAX_REVIEWABLE_HOURS) return 0;
  return Math.floor(hours * CREDITS_PER_HOUR);
}
