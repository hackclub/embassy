import { prisma } from "@/lib/prisma";
import {
  STREAK_DAY_SECONDS,
  dayKeyUTC,
  recentDayKeys,
  summariseStreak,
  type StreakSummary,
} from "@/lib/daily-streak";
import {
  querySecondsByUserDay,
  queryUserSecondsByDay,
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

// a maker is on the board only while their streak is live: the last
// qualifying UTC day must be today or yesterday, else a full day has
// passed without an hour and the streak is broken.
export function activeStreakScores(
  byUser: ReadonlyMap<string, ReadonlyMap<string, number>>,
  now: Date,
  threshold: number = STREAK_DAY_SECONDS,
  frozenByUser?: ReadonlyMap<string, ReadonlySet<string>>,
): StreakScoreRow[] {
  const todayKey = dayKeyUTC(now);
  return [...byUser.entries()]
    .flatMap(([userId, secondsByDay]) => {
      const row = summariseStreak(
        secondsByDay,
        todayKey,
        threshold,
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
  frozenByUser: Map<string, Set<string>>;
  ranked: Array<StreakScoreRow & { rank: number }>;
}> {
  const byUser = await querySecondsByUserDay();
  if (byUser.size === 0) {
    return {
      byUser,
      frozenByUser: new Map(),
      ranked: [],
    };
  }

  const userIds = [...byUser.keys()];
  const frozenByUser = await freezeDaysByUser(userIds);
  const ranked = assignStreakRanks(
    activeStreakScores(byUser, now, threshold, frozenByUser),
  );
  return { byUser, frozenByUser, ranked };
}

async function resolveLeaderboardEntries(
  rows: ReadonlyArray<StreakScoreRow & { rank: number }>,
  now: Date,
): Promise<StreakLeaderboardEntry[]> {
  if (rows.length === 0) return [];

  const userIds = rows.map((row) => row.userId);
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, slackId: true, image: true },
  });
  const nameById = new Map(users.map((u) => [u.id, u]));
  const frozen = await activeFreezeSet(userIds, now);
  const slackNames = await resolveSlackNames(users.map((u) => u.slackId));

  return rows.map((row) => {
    const user = nameById.get(row.userId);
    return {
      ...row,
      name: slackNames.get(user?.slackId ?? "") || "Anonymous",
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

  const { byUser, frozenByUser, ranked } = await loadScoredBoard(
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

export const BOARD_DAYS = 30;

// one letter a day, oldest first: c coded, f covered by a freeze, o today and
// still open, m missed
export type DayMark = "c" | "f" | "o" | "m";

export function dayMarks(
  secondsByDay: ReadonlyMap<string, number> | undefined,
  frozenDays: ReadonlySet<string> | undefined,
  now: Date,
  threshold: number = STREAK_DAY_SECONDS,
): string {
  return recentDayKeys(now, BOARD_DAYS)
    .map((day, ago): DayMark => {
      if ((secondsByDay?.get(day) ?? 0) >= threshold) return "c";
      if (frozenDays?.has(day)) return "f";
      return ago === 0 ? "o" : "m";
    })
    .reverse()
    .join("");
}

// the board as it stood when yesterday ended: nothing logged or frozen today
export function yesterdayRanks(
  byUser: ReadonlyMap<string, ReadonlyMap<string, number>>,
  frozenByUser: ReadonlyMap<string, ReadonlySet<string>>,
  now: Date,
  threshold: number = STREAK_DAY_SECONDS,
): Map<string, number> {
  const todayKey = dayKeyUTC(now);
  const before = new Map(
    [...byUser].map(([userId, days]) => {
      const past = new Map(days);
      past.delete(todayKey);
      return [userId, past] as const;
    }),
  );
  const frozenBefore = new Map(
    [...frozenByUser].map(([userId, days]) => {
      const past = new Set(days);
      past.delete(todayKey);
      return [userId, past] as const;
    }),
  );
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  return new Map(
    assignStreakRanks(
      activeStreakScores(before, yesterday, threshold, frozenBefore),
    ).map((row) => [row.userId, row.rank]),
  );
}

export type BoardStanding = {
  userId: string;
  rank: number;
  current: number;
  // places gained since yesterday, negative when lost, 0 for a new arrival
  move: number;
  // the username of a public maker page, never a real name
  handle?: string;
};

export function boardStandings(
  byUser: ReadonlyMap<string, ReadonlyMap<string, number>>,
  frozenByUser: ReadonlyMap<string, ReadonlySet<string>>,
  ranked: ReadonlyArray<StreakScoreRow & { rank: number }>,
  now: Date,
  threshold: number = STREAK_DAY_SECONDS,
): BoardStanding[] {
  const before = yesterdayRanks(byUser, frozenByUser, now, threshold);
  return ranked.map(({ userId, rank, current }) => ({
    userId,
    rank,
    current,
    move: (before.get(userId) ?? rank) - rank,
  }));
}

export type Chase =
  | { kind: "top" }
  | { kind: "level"; userId: string }
  | { kind: "behind"; userId: string; days: number };

// the maker right above, from the whole board in its own order
export function chaseFor(
  everyone: ReadonlyArray<BoardStanding>,
  userId: string,
): Chase | null {
  const at = everyone.findIndex((row) => row.userId === userId);
  if (at < 0) return null;
  const above = everyone[at - 1];
  if (!above) return { kind: "top" };
  const days = above.current - everyone[at]!.current;
  return days > 0
    ? { kind: "behind", userId: above.userId, days }
    : { kind: "level", userId: above.userId };
}

export type BoardEntry = StreakLeaderboardEntry & {
  move: number;
};

export type StreakBoard = {
  entries: BoardEntry[];
  everyone: BoardStanding[];
};

export async function getStreakBoard(
  options: { now?: Date; take?: number; threshold?: number } = {},
): Promise<StreakBoard> {
  const now = options.now ?? new Date();
  const take = options.take ?? LEADERBOARD_TOP_N;
  const threshold = options.threshold ?? STREAK_DAY_SECONDS;

  const { byUser, frozenByUser, ranked } = await loadScoredBoard(
    now,
    threshold,
  );
  const everyone = boardStandings(
    byUser,
    frozenByUser,
    ranked,
    now,
    threshold,
  );
  // past the listed ones only our own database names anyone: no slack lookups
  const handles = await publicHandles(ranked.slice(take).map((r) => r.userId));
  const top = await resolveLeaderboardEntries(ranked.slice(0, take), now);
  return {
    entries: top.map((entry, i) => ({
      ...entry,
      move: everyone[i]!.move,
    })),
    everyone: everyone.map((row) => ({
      ...row,
      handle: handles.get(row.userId),
    })),
  };
}

async function publicHandles(
  userIds: string[],
): Promise<Map<string, string>> {
  if (userIds.length === 0) return new Map();
  const rows = await prisma.makerProfile.findMany({
    where: {
      userId: { in: userIds },
      isPublic: true,
      hiddenByStaffAt: null,
    },
    select: { userId: true, username: true },
  });
  return new Map(rows.map((row) => [row.userId, row.username]));
}

export async function getMakerName(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { slackId: true },
  });
  const names = await resolveSlackNames([user?.slackId ?? null]);
  return names.get(user?.slackId ?? "") || "Anonymous";
}

// a viewer who is not on the board still gets their own days
export async function getOwnDays(
  userId: string,
  now: Date = new Date(),
): Promise<{ days: string; todaySeconds: number }> {
  const [secondsByDay, frozen] = await Promise.all([
    queryUserSecondsByDay(userId),
    freezeDaysByUser([userId]),
  ]);
  return {
    days: dayMarks(secondsByDay, frozen.get(userId), now),
    todaySeconds: secondsByDay.get(dayKeyUTC(now)) ?? 0,
  };
}
