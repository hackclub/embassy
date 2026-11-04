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
  dayKeysBetween,
} from "@/lib/hackatime-days";
import { LEADERBOARD_TOP_N, YSWS_START_DATE } from "@/lib/constants";
import { fetchSlackDisplayName } from "@/lib/slack-avatar";
import { resolveAvatarSource } from "@/lib/avatar";
import {
  activeFreezeSet,
  freezeDaysByUser,
} from "@/lib/services/streak-freeze.service";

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
  freezeActive: boolean;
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
  frozenByUser?: ReadonlyMap<string, ReadonlySet<string>>,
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
        frozenByUser?.get(userId),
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

export type DailyActivity = { day: string; makers: number };

export function dailyActivityFrom(
  byUser: ReadonlyMap<string, ReadonlyMap<string, number>>,
  since: string,
  now: Date,
): DailyActivity[] {
  const counts = new Map<string, number>();
  for (const days of byUser.values()) {
    for (const [day, seconds] of days) {
      if (seconds > 0) counts.set(day, (counts.get(day) ?? 0) + 1);
    }
  }
  return dayKeysBetween(since, dayKeyUTC(now)).map((day) => ({
    day,
    makers: counts.get(day) ?? 0,
  }));
}

export async function getDailyActivity(
  options: { now?: Date; since?: string } = {},
): Promise<DailyActivity[]> {
  const now = options.now ?? new Date();
  const since = options.since ?? YSWS_START_DATE;
  const byUser = await querySecondsByUserDay(since);
  return dailyActivityFrom(byUser, since, now);
}

async function loadScoredBoard(
  now: Date,
  threshold: number,
): Promise<{
  byUser: Map<string, Map<string, number>>;
  journaledDays: Map<string, Set<string>>;
  frozenByUser: Map<string, Set<string>>;
  ranked: Array<StreakScoreRow & { rank: number }>;
}> {
  const byUser = await querySecondsByUserDay();
  if (byUser.size === 0) {
    return {
      byUser,
      journaledDays: new Map(),
      frozenByUser: new Map(),
      ranked: [],
    };
  }

  const userIds = [...byUser.keys()];
  const [journaledDays, frozenByUser] = await Promise.all([
    journaledDayKeysByUser(userIds),
    freezeDaysByUser(userIds),
  ]);
  const ranked = assignStreakRanks(
    activeStreakScores(byUser, now, threshold, journaledDays, frozenByUser),
  );
  return { byUser, journaledDays, frozenByUser, ranked };
}

async function resolveLeaderboardEntries(
  rows: ReadonlyArray<StreakScoreRow & { rank: number }>,
  now: Date,
): Promise<StreakLeaderboardEntry[]> {
  if (rows.length === 0) return [];

  const userIds = rows.map((row) => row.userId);
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, displayName: true, slackId: true, image: true },
  });
  const nameById = new Map(users.map((u) => [u.id, u]));
  const frozen = await activeFreezeSet(userIds, now);
  const slackNames = await resolveSlackNames(
    users.filter((u) => !u.displayName).map((u) => u.slackId),
  );

  return rows.map((row) => {
    const user = nameById.get(row.userId);
    return {
      ...row,
      name:
        user?.displayName || slackNames.get(user?.slackId ?? "") || "Anonymous",
      image: user ? resolveAvatarSource(user) : null,
      slackId: user?.slackId ?? null,
      freezeActive: frozen.has(row.userId),
    };
  });
}

export async function getStreakLeaderboard(
  options: { now?: Date; take?: number; threshold?: number } = {},
): Promise<StreakLeaderboardEntry[]> {
  const now = options.now ?? new Date();
  const take = options.take ?? LEADERBOARD_TOP_N;
  const threshold = options.threshold ?? STREAK_DAY_SECONDS;

  const { ranked } = await loadScoredBoard(now, threshold);
  return resolveLeaderboardEntries(ranked.slice(0, take), now);
}

export type LeaderboardStanding = StreakSummary & {
  userId: string;
  rank: number | null;
};

export type StreakLeaderboardSnapshot = {
  entries: StreakLeaderboardEntry[];
  activeMakers: number;
  standings: LeaderboardStanding[];
  activity: DailyActivity[];
};

export async function getStreakLeaderboardSnapshot(
  options: { now?: Date; take?: number; threshold?: number } = {},
): Promise<StreakLeaderboardSnapshot> {
  const now = options.now ?? new Date();
  const take = options.take ?? LEADERBOARD_TOP_N;
  const threshold = options.threshold ?? STREAK_DAY_SECONDS;

  const { byUser, journaledDays, frozenByUser, ranked } = await loadScoredBoard(
    now,
    threshold,
  );
  const todayKey = dayKeyUTC(now);
  const rankByUser = new Map(ranked.map((row) => [row.userId, row.rank]));
  const standings = [...byUser.entries()].map(([userId, secondsByDay]) => ({
    userId,
    ...summariseStreak(
      secondsByDay,
      todayKey,
      threshold,
      journaledDays.get(userId) ?? NO_JOURNALED_DAYS,
      frozenByUser.get(userId),
    ),
    rank: rankByUser.get(userId) ?? null,
  }));

  return {
    entries: await resolveLeaderboardEntries(ranked.slice(0, take), now),
    activeMakers: ranked.length,
    standings,
    activity: dailyActivityFrom(byUser, YSWS_START_DATE, now),
  };
}
