import { CREDITS_PER_HOUR } from "@/lib/constants";

export function workHours(price: number): string {
  const hours = price / CREDITS_PER_HOUR;
  return hours < 1 ? "under 1h of work" : `about ${Math.round(hours)}h of work`;
}
