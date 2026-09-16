import { redis } from "@/lib/redis";
import { getLinkedAccount, fetchDayHours } from "@/lib/hackatime";

export const STREAK_DAILY_SECONDS = 3600;
const STREAK_LOOKBACK_DAYS = 30;
const CACHE_TTL_SECONDS = 600;

export type DailyStreak = {
  linked: boolean;
  /** Last 7 days, oldest first; null when the sync failed. */
  days: boolean[] | null;
  /** Consecutive qualifying days through today (or yesterday if today is short). */
  streak: number | null;
};

function dayKey(offset: number): string {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - offset);
  return d.toISOString().slice(0, 10);
}

export async function getDailyStreak(userId: string): Promise<DailyStreak> {
  const cacheKey = `hackatime:streak:${userId}`;
  try {
    const cached = await redis.get(cacheKey);
    if (cached !== null) {
      const parsed = JSON.parse(cached) as {
        days?: unknown;
        streak?: unknown;
      };
      if (
        Array.isArray(parsed.days) &&
        parsed.days.length === 7 &&
        parsed.days.every((d) => typeof d === "boolean") &&
        typeof parsed.streak === "number"
      ) {
        return {
          linked: true,
          days: parsed.days as boolean[],
          streak: parsed.streak,
        };
      }
    }
  } catch {
    // cache is best effort, fall through to live
  }

  const linked = await getLinkedAccount(userId);
  if (!linked) return { linked: false, days: null, streak: null };

  const keys = Array.from({ length: STREAK_LOOKBACK_DAYS }, (_, i) =>
    dayKey(i),
  );
  const seconds = await Promise.all(
    keys.map((date) => fetchDayHours(linked.accessToken, date)),
  );
  if (seconds.some((s) => s === null)) {
    return { linked: true, days: null, streak: null };
  }

  const met = (seconds as number[]).map((s) => s >= STREAK_DAILY_SECONDS);
  let streak = 0;
  for (let i = met[0] ? 0 : 1; i < met.length; i++) {
    if (!met[i]) break;
    streak++;
  }

  const days = met.slice(0, 7).reverse();
  try {
    await redis.set(cacheKey, JSON.stringify({ days, streak }), "EX", CACHE_TTL_SECONDS);
  } catch {
    // non-fatal
  }
  return { linked: true, days, streak };
}
