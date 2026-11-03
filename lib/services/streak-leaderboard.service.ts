import { prisma } from "@/lib/prisma";
import {
  STREAK_DAY_SECONDS,
  dayKeyUTC,
  summariseStreak,
  type StreakSummary,
} from "@/lib/daily-streak";
import {
  querySecondsByUserDay,
  journaledDayKeysByUser,
} from "@/lib/hackatime-days";
import { LEADERBOARD_TOP_N } from "@/lib/constants";
import { fetchSlackDisplayName } from "@/lib/slack-avatar";
import { resolveAvatarSource } from "@/lib/avatar";

const SLACK_NAME_LOOKUP_BUDGET_MS = 1500;

async function resolveSlackNames(
  slackIds: (string | null)[],
): Promise<Map<string, string>> {
  const wanted = [
    ...new Set(slackIds.filter((id): id is string => Boolean(id))),
  ];
  const found = new Map<string, string>();
  await Promise.all(
    wanted.map(async (slackId) => {
      const name = await Promise.race([
        fetchSlackDisplayName(slackId),
        new Promise<null>((resolve) =>
          setTimeout(() => resolve(null), SLACK_NAME_LOOKUP_BUDGET_MS),
        ),
      ]);
      if (name) found.set(slackId, name);
    }),
  );
  return found;
}

export type StreakLeaderboardEntry = StreakSummary & {
  rank: number;
  userId: string;
  name: string;
  image: string | null;
  slackId: string | null;
};

export type StreakScoreRow = StreakSummary & { userId: string };

const NO_JOURNALED_DAYS = new Set<string>();

// a maker is on the board only while their streak is live: the last
// qualifying UTC day must be today or yesterday, else a full day has
// passed without an hour and the streak is broken.
export function activeStreakScores(
  byUser: ReadonlyMap<string, ReadonlyMap<string, number>>,
  now: Date,
  threshold: number = STREAK_DAY_SECONDS,
  journaledDays?: ReadonlyMap<string, ReadonlySet<string>>,
): StreakScoreRow[] {
  const todayKey = dayKeyUTC(now);
  return [...byUser.entries()]
    .flatMap(([userId, secondsByDay]) => {
      const row = summariseStreak(
        secondsByDay,
        todayKey,
        threshold,
        journaledDays
          ? (journaledDays.get(userId) ?? NO_JOURNALED_DAYS)
          : undefined,
      );
      return row.current > 0 ? [{ userId, ...row }] : [];
    })
    .sort(
      (a, b) =>
        b.current - a.current ||
        b.longest - a.longest ||
        b.totalDays - a.totalDays ||
        b.totalSeconds - a.totalSeconds,
    );
}

export function assignStreakRanks(
  rows: StreakScoreRow[],
): Array<StreakScoreRow & { rank: number }> {
  let prevKey: string | null = null;
  let rank = 0;
  return rows.map((row, i) => {
    const key = `${row.current}:${row.longest}:${row.totalDays}`;
    if (key !== prevKey) rank = i + 1;
    prevKey = key;
    return { ...row, rank };
  });
}

export async function getStreakLeaderboard(
  options: { now?: Date; take?: number; threshold?: number } = {},
): Promise<StreakLeaderboardEntry[]> {
  const now = options.now ?? new Date();
  const take = options.take ?? LEADERBOARD_TOP_N;
  const threshold = options.threshold ?? STREAK_DAY_SECONDS;

  const byUser = await querySecondsByUserDay();
  if (byUser.size === 0) return [];

  const journaledDays = await journaledDayKeysByUser([...byUser.keys()]);

  const scored = activeStreakScores(
    byUser,
    now,
    threshold,
    journaledDays,
  ).slice(0, take);

  const users = await prisma.user.findMany({
    where: { id: { in: scored.map((row) => row.userId) } },
    select: { id: true, displayName: true, slackId: true, image: true },
  });
  const nameById = new Map(users.map((u) => [u.id, u]));
  const slackNames = await resolveSlackNames(
    users.filter((u) => !u.displayName).map((u) => u.slackId),
  );

  return assignStreakRanks(scored).map((row) => {
    const user = nameById.get(row.userId);
    return {
      ...row,
      name:
        user?.displayName || slackNames.get(user?.slackId ?? "") || "Anonymous",
      image: user ? resolveAvatarSource(user) : null,
      slackId: user?.slackId ?? null,
    };
  });
}
