import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { getLinkedAccount, fetchTrackedTime } from "@/lib/hackatime";

/** The YSWS passport requirement, in tracked Hackatime hours. */
export const PASSPORT_REQUIRED_HOURS = 7;

// Passport hours = sum of Hackatime time across the projects attached to this
// user's Embassy profile, not their global total. Project names come from the
// user's own rows and are fetched with their own token (no cross-user access);
// names are deduped before summing, archived projects report 0, and a failed
// Hackatime call returns hours:null (UI "syncing…") caching nothing. Short-TTL,
// best-effort redis.
const CACHE_TTL_SECONDS = 120;

export async function getPassportHours(
  userId: string,
): Promise<{ linked: boolean; hours: number | null }> {
  const cacheKey = `hackatime:passport:${userId}`;
  try {
    const cached = await redis.get(cacheKey);
    if (cached !== null) {
      const n = Number(cached);
      if (Number.isFinite(n)) return { linked: true, hours: n };
    }
  } catch {
    // cache is best effort, fall through to live
  }

  const linked = await getLinkedAccount(userId);
  if (!linked) return { linked: false, hours: null };

  const rows = await prisma.project.findMany({
    where: { userId, hackatimeProject: { not: null } },
    select: { hackatimeProject: true },
  });
  const names = [
    ...new Set(
      rows
        .map((r) => r.hackatimeProject?.trim())
        .filter((n): n is string => Boolean(n)),
    ),
  ];

  if (names.length === 0) {
    try {
      await redis.set(cacheKey, "0", "EX", CACHE_TTL_SECONDS);
    } catch {
      // non-fatal
    }
    return { linked: true, hours: 0 };
  }

  const totals = await fetchTrackedTime(linked.accessToken, names);
  if (!totals) return { linked: true, hours: null };

  let seconds = 0;
  for (const name of names) seconds += totals.get(name) ?? 0;
  const hours = Math.floor((seconds / 3600) * 100) / 100;

  try {
    await redis.set(cacheKey, String(hours), "EX", CACHE_TTL_SECONDS);
  } catch {
    // failed write = no cache this round
  }
  return { linked: true, hours };
}
