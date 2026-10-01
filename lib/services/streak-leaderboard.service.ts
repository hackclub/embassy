import { prisma } from "@/lib/prisma";
import {
  STREAK_DAY_SECONDS,
  dayKeyUTC,
  summariseStreak,
  type StreakSummary,
} from "@/lib/daily-streak";
import { LEADERBOARD_TOP_N } from "@/lib/constants";

export type StreakLeaderboardEntry = StreakSummary & {
  rank: number;
  userId: string;
  name: string;
  image: string | null;
};

type DailyRow = {
  userId: string;
  day: string;
  seconds: bigint | number;
};

/**
 * Per-user per-day journalled seconds, from our own rows. Shared by the board
 * and the raffle so both agree on what "a qualifying day" is. See
 * getStreakLeaderboard for why null-claim rows are excluded.
 */
export async function querySecondsByUserDay(): Promise<
  Map<string, Map<string, number>>
> {
  const rows = await prisma.$queryRaw<DailyRow[]>`
    SELECT "userId",
           to_char(date_trunc('day', "entryDate" AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS "day",
           SUM("capturedSeconds")::bigint AS "seconds"
    FROM "JournalEntry"
    WHERE "capturedSeconds" IS NOT NULL
    GROUP BY 1, 2
  `;

  const byUser = new Map<string, Map<string, number>>();
  for (const row of rows) {
    const seconds = Number(row.seconds);
    if (!Number.isFinite(seconds)) continue;
    let days = byUser.get(row.userId);
    if (!days) {
      days = new Map();
      byUser.set(row.userId, days);
    }
    days.set(row.day, seconds);
  }
  return byUser;
}

/**
 * Makers ranked by daily journal streak.
 *
 * Reads our own journal rows rather than asking Hackatime per maker: the board
 * is about journalled time, and one grouped query keeps it a single round trip
 * instead of one API call per row. Entries with a null claim (legacy rows, an
 * unlinked account, a failed read) are excluded — an unmeasured day is not a
 * zero-hour day, it is an unknown one, and must not break a streak.
 */
export async function getStreakLeaderboard(
  options: { now?: Date; take?: number; threshold?: number } = {},
): Promise<StreakLeaderboardEntry[]> {
  const now = options.now ?? new Date();
  const take = options.take ?? LEADERBOARD_TOP_N;
  const threshold = options.threshold ?? STREAK_DAY_SECONDS;
  const todayKey = dayKeyUTC(now);

  const byUser = await querySecondsByUserDay();
  if (byUser.size === 0) return [];

  const users = await prisma.user.findMany({
    where: { id: { in: [...byUser.keys()] } },
    select: { id: true, displayName: true, image: true },
  });
  const nameById = new Map(users.map((u) => [u.id, u]));

  const scored = [...byUser.entries()]
    .map(([userId, secondsByDay]) => ({
      userId,
      ...summariseStreak(secondsByDay, todayKey, threshold),
    }))
    // On the board once you've cleared a single day; an unranked maker with no
    // qualifying day isn't "on a streak" of anything.
    .filter((row) => row.totalDays > 0)
    .sort(
      (a, b) =>
        b.current - a.current ||
        b.longest - a.longest ||
        b.totalDays - a.totalDays ||
        b.totalSeconds - a.totalSeconds,
    )
    .slice(0, take);

  let prevKey: string | null = null;
  let rank = 0;
  return scored.map((row, i) => {
    // Shared ranks on the same streak, so equal streaks read as equal.
    const key = `${row.current}:${row.longest}:${row.totalDays}`;
    if (key !== prevKey) rank = i + 1;
    prevKey = key;
    const user = nameById.get(row.userId);
    return {
      ...row,
      rank,
      // Community handle only. `name` may hold a legal name and must never
      // render on a shared surface.
      name: user?.displayName ?? "Anonymous",
      image: user?.image ?? null,
    };
  });
}
