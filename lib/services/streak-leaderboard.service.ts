import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import {
  STREAK_DAY_SECONDS,
  dayKeyUTC,
  summariseStreak,
  type StreakSummary,
} from "@/lib/daily-streak";
import { LEADERBOARD_TAG, LEADERBOARD_TOP_N } from "@/lib/constants";
import { fetchSlackDisplayName } from "@/lib/slack-avatar";
import { resolveAvatarSource } from "@/lib/avatar";

export { LEADERBOARD_TAG } from "@/lib/constants";

const SLACK_NAME_LOOKUP_BUDGET_MS = 1500;

async function resolveSlackNames(
  slackIds: (string | null)[],
): Promise<Map<string, string>> {
  const wanted = [...new Set(slackIds.filter((id): id is string => Boolean(id)))];
  const found = new Map<string, string>();
  await Promise.all(
    wanted.map(async (slackId) => {
      const name = await Promise.race([
        fetchSlackDisplayName(slackId),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), SLACK_NAME_LOOKUP_BUDGET_MS)),
      ]);
      if (name) found.set(slackId, name);
    }),
  );
  return found;
}

const LEADERBOARD_REVALIDATE_SECONDS = 300;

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

async function computeStreakLeaderboard(
  options: { now?: Date; take?: number; threshold?: number } = {},
): Promise<StreakLeaderboardEntry[]> {
  const now = options.now ?? new Date();
  const take = options.take ?? LEADERBOARD_TOP_N;
  const threshold = options.threshold ?? STREAK_DAY_SECONDS;
  const todayKey = dayKeyUTC(now);

  const byUser = await querySecondsByUserDay();
  if (byUser.size === 0) return [];

  const scored = [...byUser.entries()]
    .map(([userId, secondsByDay]) => ({
      userId,
      ...summariseStreak(secondsByDay, todayKey, threshold),
    }))
    .filter((row) => row.totalDays > 0)
    .sort(
      (a, b) =>
        b.current - a.current ||
        b.longest - a.longest ||
        b.totalDays - a.totalDays ||
        b.totalSeconds - a.totalSeconds,
    )
    .slice(0, take);

  const users = await prisma.user.findMany({
    where: { id: { in: scored.map((row) => row.userId) } },
    select: { id: true, displayName: true, slackId: true, image: true },
  });
  const nameById = new Map(users.map((u) => [u.id, u]));
  // The leaderboard is public, so it never shows the legal name. A maker who has set
  // a preferred name in Hack Club Accounts is shown that. Otherwise their Hack Club
  // Slack display name is used, which is the handle other members already know them
  // by and is public by nature. The Slack lookup is Redis cached for a day by the
  // helper, and it is given a short budget so a slow Slack cannot hold the page.
  const slackNames = await resolveSlackNames(
    users.filter((u) => !u.displayName).map((u) => u.slackId),
  );

  let prevKey: string | null = null;
  let rank = 0;
  return scored.map((row, i) => {
    const key = `${row.current}:${row.longest}:${row.totalDays}`;
    if (key !== prevKey) rank = i + 1;
    prevKey = key;
    const user = nameById.get(row.userId);
    return {
      ...row,
      rank,
      name: user?.displayName || slackNames.get(user?.slackId ?? "") || "Anonymous",
      // Must match resolveAvatarSource in lib/avatar.ts, which the /api/avatar
      // route uses. Every maker in prod has a null image column, so reading
      // user.image alone rendered initials for everyone and made the avatar
      // proxy's Slack fallback unreachable from the page.
      image: user ? resolveAvatarSource(user) : null,
    };
  });
}

export const getStreakLeaderboard = unstable_cache(
  computeStreakLeaderboard,
  ["streak-leaderboard"],
  { tags: [LEADERBOARD_TAG], revalidate: LEADERBOARD_REVALIDATE_SECONDS },
);
