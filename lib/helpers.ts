import { CREDITS_PER_HOUR, MAX_REVIEWABLE_HOURS } from "@/lib/constants";

export function creditsForHours(hours: number | null): number {
  if (hours === null) return 0;
  return Math.floor(Math.min(Math.max(hours, 0), MAX_REVIEWABLE_HOURS) * CREDITS_PER_HOUR);
}