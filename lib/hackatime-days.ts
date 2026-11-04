import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { fetchClaimedDaySeconds, getLinkedAccount } from "./hackatime";
import { YSWS_START_DATE } from "./constants";
import { dayKeyUTC } from "./daily-streak";
import { nodePostgresConnectionString } from "./pg-url";

const pool = new Pool({
  connectionString: nodePostgresConnectionString(
    process.env.DATABASE_URL ||
      "postgresql://whoami:whoami@127.0.0.1:5566/whoami?schema=public",
  ),
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  statement_timeout: 15000,
  query_timeout: 20000,
  lock_timeout: 10000,
});

async function query<T>(text: string, params?: unknown[]): Promise<T> {
  const { rows } = await pool.query(text, params);
  return rows as T;
}

async function disconnect(): Promise<void> {
  await pool.end();
}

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

async function claimNamesForUser(userId: string): Promise<string[]> {
  const rows = await query<{ name: string }[]>(
    `SELECT DISTINCT name FROM "ProjectHackatimeClaim" WHERE "userId" = $1`,
    [userId],
  );
  return rows.map((row) => row.name);
}

export async function syncUserHackatimeDays(
  userId: string,
  options: { since: string; now?: Date; refreshAllDays?: boolean },
): Promise<{ fetched: number; failed: number; skipped: boolean }> {
  const linked = await getLinkedAccount(userId);
  if (!linked) return { fetched: 0, failed: 0, skipped: true };
  const names = await claimNamesForUser(userId);

  const today = dayKeyUTC(options.now ?? new Date());
  const days = dayKeysBetween(options.since, today);
  if (days.length === 0) return { fetched: 0, failed: 0, skipped: false };

  const existing = await query<{ day: string; hackatimeUid: string }[]>(
    `SELECT "day", "hackatimeUid" FROM "HackatimeDay" WHERE "userId" = $1 AND "day" = ANY($2)`,
    [userId, days],
  );
  const have = new Set(
    existing
      .filter((row) => row.hackatimeUid === linked.hackatimeUid)
      .map((row) => row.day),
  );
  const refresh = options.refreshAllDays
    ? new Set(days)
    : new Set(days.slice(-2));
  const wanted = days.filter((day) => !have.has(day) || refresh.has(day));

  let fetched = 0;
  for (const day of wanted) {
    const seconds = await fetchClaimedDaySeconds(
      linked.accessToken,
      names,
      day,
    );
    if (seconds === null) return { fetched, failed: 1, skipped: false };
    // a broken hackatime window once zeroed every streak in a single run
    await query(
      `INSERT INTO "HackatimeDay" ("id", "userId", "hackatimeUid", "day", "seconds")
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT ("userId", "day") DO UPDATE SET
         "hackatimeUid" = EXCLUDED."hackatimeUid",
         "seconds" = CASE
           WHEN EXCLUDED."hackatimeUid" = "HackatimeDay"."hackatimeUid" AND EXCLUDED."seconds" = 0
             THEN "HackatimeDay"."seconds"
           ELSE EXCLUDED."seconds"
         END`,
      [randomUUID(), userId, linked.hackatimeUid, day, seconds],
    );
    fetched++;
  }
  return { fetched, failed: 0, skipped: false };
}

export async function syncHackatimeDays(
  options: {
    since?: string;
    now?: Date;
    concurrency?: number;
    refreshAllDays?: boolean;
  } = {},
): Promise<HackatimeDaySyncResult> {
  const since = options.since ?? YSWS_START_DATE;
  const now = options.now ?? new Date();

  const users = await query<{ id: string }[]>(
    `SELECT id FROM "User" WHERE "hackatimeUid" IS NOT NULL`,
  );

  let fetched = 0;
  let failed = 0;
  let skipped = 0;
  if (users && users.length > 0) {
    await forEachWithConcurrency(
      users,
      options.concurrency ?? 4,
      async (user) => {
        const result = await syncUserHackatimeDays(user.id, {
          since,
          now,
          refreshAllDays: options.refreshAllDays,
        });
        fetched += result.fetched;
        failed += result.failed;
        if (result.skipped) skipped++;
      },
    );
  }

  await disconnect();
  return { users: users?.length ?? 0, fetched, failed, skipped };
}

export async function journaledDayKeysByUser(
  userIds: readonly string[],
): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (userIds.length === 0) return out;
  const rows = await query<{ userId: string; entryDate: Date }[]>(
    `SELECT "userId", "entryDate" FROM "JournalEntry" WHERE "userId" = ANY($1::text[])`,
    [userIds],
  );
  for (const row of rows) {
    if (!Number.isFinite(row.entryDate.getTime())) continue;
    let days = out.get(row.userId);
    if (!days) {
      days = new Set();
      out.set(row.userId, days);
    }
    days.add(dayKeyUTC(row.entryDate));
  }
  return out;
}

export async function hasJournalDay(
  userId: string,
  dayKey: string,
): Promise<boolean> {
  const dayStart = new Date(`${dayKey}T00:00:00.000Z`);
  const dayEnd = new Date(dayStart.getTime() + 86400000);
  const rows = await query<{ found: number }[]>(
    `SELECT 1 AS found FROM "JournalEntry" WHERE "userId" = $1 AND "entryDate" >= $2 AND "entryDate" < $3 LIMIT 1`,
    [userId, dayStart.toISOString(), dayEnd.toISOString()],
  );
  return rows.length > 0;
}

export async function queryUserSecondsByDay(
  userId: string,
  since: string = YSWS_START_DATE,
): Promise<Map<string, number>> {
  const rows = await query<{ day: string; seconds: number }[]>(
    `SELECT "day", "seconds" FROM "HackatimeDay"
     WHERE "userId" = $1 AND "day" >= $2
       AND "hackatimeUid" = (SELECT "hackatimeUid" FROM "User" WHERE "id" = $1)`,
    [userId, since],
  );
  return new Map(rows.map((row) => [row.day, row.seconds]));
}

export async function querySecondsByUserDay(
  since: string = YSWS_START_DATE,
): Promise<Map<string, Map<string, number>>> {
  const users = await query<{ id: string; hackatimeUid: string }[]>(
    `SELECT id, "hackatimeUid" FROM "User" WHERE "hackatimeUid" IS NOT NULL`,
  );

  if (users.length === 0) return new Map();

  const currentUid = new Map(users.map((user) => [user.id, user.hackatimeUid]));

  const rows = await query<
    { userId: string; hackatimeUid: string; day: string; seconds: number }[]
  >(
    `SELECT "userId", "hackatimeUid", "day", "seconds" FROM "HackatimeDay" WHERE "day" >= $1 AND "userId" = ANY($2)`,
    [since, users.map((user) => user.id)],
  );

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
