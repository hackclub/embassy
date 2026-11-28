import { YSWS_START_DATE } from "@/lib/constants";
import { dayKeyUTC, summariseStreak } from "@/lib/daily-streak";
import { prisma } from "@/lib/prisma";
import {
  freezeDaysByUser,
  streakFreezeCount,
} from "@/lib/services/streak-freeze.service";
import { summariseShips, type ShipStats } from "./shipStats";
import { buildStreakWeek, type StreakDay } from "./streakWeek";

export type StreakStats = {
  current: number;
  longest: number;
  freezes: number;
  shipped: number;
  loggedHours: number;
  ships: ShipStats;
  week: StreakDay[];
};

export async function loadStreakStats(userId: string): Promise<StreakStats> {
  const now = new Date();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { hackatimeUid: true },
  });
  const [days, frozenByUser, freezeCount, shipRows] = await Promise.all([
    user?.hackatimeUid
      ? prisma.hackatimeDay.findMany({
          where: {
            userId,
            hackatimeUid: user.hackatimeUid,
            day: { gte: YSWS_START_DATE },
          },
          select: { day: true, seconds: true },
        })
      : [],
    freezeDaysByUser([userId]),
    streakFreezeCount(userId),
    prisma.submission.findMany({
      where: { userId, status: { notIn: ["DRAFT", "REJECTED"] } },
      select: {
        status: true,
        projectId: true,
        ariApprovedHours: true,
        journalHours: true,
        hackatimeHours: true,
        creditsAwarded: true,
      },
    }),
  ]);

  const secondsByDay = new Map(days.map((row) => [row.day, row.seconds]));
  const frozenDays = frozenByUser.get(userId) ?? new Set<string>();
  const summary = summariseStreak(
    secondsByDay,
    dayKeyUTC(now),
    undefined,
    frozenDays,
  );
  const totalSeconds = days.reduce((sum, row) => sum + row.seconds, 0);

  return {
    current: summary.current,
    longest: summary.longest,
    freezes: freezeCount.remaining,
    shipped: shipRows.length,
    loggedHours: Math.floor(totalSeconds / 3600),
    ships: summariseShips(shipRows),
    week: buildStreakWeek(secondsByDay, frozenDays, now),
  };
}
