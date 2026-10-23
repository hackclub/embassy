import { prisma } from "@/lib/prisma";
import { fetchDayHours, getLinkedAccount } from "@/lib/hackatime";
import { YSWS_START_DATE } from "@/lib/constants";
import { dayKeyUTC } from "@/lib/daily-streak";

export type HackatimeDaySyncResult = {
  users: number;
  fetched: number;
  failed: number;
  skipped: number;
};

export function dayKeysBetween(startDay: string, endDay: string): string[] {
  const cursor = new Date(`${startDay}T00:00:00.000Z`);
  const end = new Date(`${endDay}T00:00:00.000Z`);
  if (Number.isNaN(cursor.getTime()) || Number.isNaN(end.getTime())) return [];
  const days: string[] = [];
  while (cursor <= end) {
    days.push(dayKeyUTC(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

async function forEachWithConcurrency<T>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const workers = Array.from(
    { length: Math.min(Math.max(1, limit), items.length) },
    async () => {
      while (true) {
        const index = next++;
        if (index >= items.length) return;
        await run(items[index]!);
      }
    },
  );
  await Promise.all(workers);
}

export async function syncUserHackatimeDays(
  userId: string,
  options: { since: string; now?: Date },
): Promise<{ fetched: number; failed: number; skipped: boolean }> {
  const linked = await getLinkedAccount(userId);
  if (!linked) return { fetched: 0, failed: 0, skipped: true };

  const today = dayKeyUTC(options.now ?? new Date());
  const days = dayKeysBetween(options.since, today);
  if (days.length === 0) return { fetched: 0, failed: 0, skipped: false };

  const existing = await prisma.hackatimeDay.findMany({
    where: { userId, day: { in: days } },
    select: { day: true, hackatimeUid: true },
  });
  const have = new Set(
    existing
      .filter((row) => row.hackatimeUid === linked.hackatimeUid)
      .map((row) => row.day),
  );
  const refresh = new Set(days.slice(-2));
  const wanted = days.filter((day) => !have.has(day) || refresh.has(day));

  let fetched = 0;
  for (const day of wanted) {
    const seconds = await fetchDayHours(linked.accessToken, day);
    if (seconds === null) return { fetched, failed: 1, skipped: false };
    await prisma.hackatimeDay.upsert({
      where: { userId_day: { userId, day } },
      create: { userId, hackatimeUid: linked.hackatimeUid, day, seconds },
      update: { hackatimeUid: linked.hackatimeUid, seconds },
    });
    fetched++;
  }
  return { fetched, failed: 0, skipped: false };
}

export async function syncHackatimeDays(
  options: { since?: string; now?: Date; concurrency?: number } = {},
): Promise<HackatimeDaySyncResult> {
  const since = options.since ?? YSWS_START_DATE;
  const now = options.now ?? new Date();
  const users = await prisma.user.findMany({
    where: { hackatimeUid: { not: null } },
    select: { id: true },
  });

  let fetched = 0;
  let failed = 0;
  let skipped = 0;
  await forEachWithConcurrency(users, options.concurrency ?? 4, async (user) => {
    const result = await syncUserHackatimeDays(user.id, { since, now });
    fetched += result.fetched;
    failed += result.failed;
    if (result.skipped) skipped++;
  });

  return { users: users.length, fetched, failed, skipped };
}

export async function querySecondsByUserDay(
  since: string = YSWS_START_DATE,
): Promise<Map<string, Map<string, number>>> {
  const users = await prisma.user.findMany({
    where: { hackatimeUid: { not: null } },
    select: { id: true, hackatimeUid: true },
  });
  if (users.length === 0) return new Map();
  const currentUid = new Map(users.map((user) => [user.id, user.hackatimeUid]));

  const rows = await prisma.hackatimeDay.findMany({
    where: {
      day: { gte: since },
      userId: { in: users.map((user) => user.id) },
    },
    select: { userId: true, hackatimeUid: true, day: true, seconds: true },
  });

  const byUser = new Map<string, Map<string, number>>();
  for (const row of rows) {
    if (currentUid.get(row.userId) !== row.hackatimeUid) continue;
    let days = byUser.get(row.userId);
    if (!days) {
      days = new Map();
      byUser.set(row.userId, days);
    }
    days.set(row.day, row.seconds);
  }
  return byUser;
}
