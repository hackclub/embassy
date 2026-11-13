import { prisma } from "@/lib/prisma";
import {
  STREAK_DAY_SECONDS,
  currentStreak,
  dayKeyUTC,
  qualifyingDays,
  recentDayKeys,
} from "@/lib/daily-streak";
import {
  querySecondsByUserDay,
  queryUserSecondsByDay,
} from "@/lib/hackatime-days";
import { spendCredits } from "@/lib/services/credits.service";

export const STREAK_FREEZE_COST = 3;
export const FREE_FREEZE_TYPE = "free";

export type BuyFreezeResult = { ok: true } | { ok: false; error: string };

// deploy runs the migration, but a rolling restart can serve requests against a
// database that has not caught up yet; a missing table must not take the board down.
function isMissingTable(error: unknown): boolean {
  return (
    error instanceof Error && (error as { code?: string }).code === "P2021"
  );
}

// a freeze covers a missed day, so it stays visible for the same two-day
// window that keeps a streak on the board.
export function freezeWindow(now: Date = new Date()): string[] {
  return recentDayKeys(now, 2);
}

function missedDayKey(now: Date): string {
  const day = new Date(now);
  day.setUTCDate(day.getUTCDate() - 1);
  return dayKeyUTC(day);
}

export async function freezeDaysByUser(
  userIds: readonly string[],
): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (userIds.length === 0) return out;
  try {
    const rows = await prisma.streakFreeze.findMany({
      where: { userId: { in: [...userIds] } },
      select: { userId: true, day: true },
    });
    for (const row of rows) {
      const days = out.get(row.userId) ?? new Set<string>();
      days.add(row.day);
      out.set(row.userId, days);
    }
    return out;
  } catch (error) {
    if (isMissingTable(error)) return out;
    throw error;
  }
}

export function deservesFreeFreeze(
  qualifying: ReadonlySet<string>,
  missedDay: string,
): boolean {
  if (qualifying.has(missedDay)) return false;
  return currentStreak(qualifying, missedDay) > 0;
}

export async function activeFreezeSet(
  userIds: readonly string[],
  now: Date = new Date(),
): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  try {
    const rows = await prisma.streakFreeze.findMany({
      where: { userId: { in: [...userIds] }, day: { in: freezeWindow(now) } },
      select: { userId: true },
    });
    return new Set(rows.map((row) => row.userId));
  } catch (error) {
    if (isMissingTable(error)) return new Set();
    throw error;
  }
}

export async function ensureFreeFreeze(
  userId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const missedDay = missedDayKey(now);
  try {
    const existing = await prisma.streakFreeze.findFirst({
      where: { userId, OR: [{ day: missedDay }, { type: FREE_FREEZE_TYPE }] },
      select: { id: true },
    });
    if (existing) return false;

    const secondsByDay = await queryUserSecondsByDay(userId);
    const qualifying = qualifyingDays(secondsByDay, STREAK_DAY_SECONDS);
    if (!deservesFreeFreeze(qualifying, missedDay)) return false;

    await prisma.streakFreeze.create({
      data: {
        userId,
        day: missedDay,
        type: FREE_FREEZE_TYPE,
        isAutoApplied: true,
        stampsCost: 0,
      },
    });
    return true;
  } catch (error) {
    if (isMissingTable(error)) return false;
    const code =
      error instanceof Error ? (error as { code?: string }).code : undefined;
    if (code === "P2002") return false;
    throw error;
  }
}

export async function applyFreeFreezes(
  now: Date = new Date(),
): Promise<number> {
  const missedDay = missedDayKey(now);
  try {
    const byUser = await querySecondsByUserDay();
    if (byUser.size === 0) return 0;

    const userIds = [...byUser.keys()];
    const [frozen, usedFree] = await Promise.all([
      prisma.streakFreeze.findMany({
        where: { userId: { in: userIds }, day: missedDay },
        select: { userId: true },
      }),
      prisma.streakFreeze.findMany({
        where: { userId: { in: userIds }, type: FREE_FREEZE_TYPE },
        select: { userId: true },
      }),
    ]);
    const skip = new Set([...frozen, ...usedFree].map((row) => row.userId));
    const candidates = userIds.filter((userId) => {
      if (skip.has(userId)) return false;
      const qualifying = qualifyingDays(
        byUser.get(userId) ?? new Map<string, number>(),
        STREAK_DAY_SECONDS,
      );
      return deservesFreeFreeze(qualifying, missedDay);
    });
    if (candidates.length === 0) return 0;

    const { count } = await prisma.streakFreeze.createMany({
      data: candidates.map((userId) => ({
        userId,
        day: missedDay,
        type: FREE_FREEZE_TYPE,
        isAutoApplied: true,
        stampsCost: 0,
      })),
      skipDuplicates: true,
    });
    return count;
  } catch (error) {
    if (isMissingTable(error)) return 0;
    throw error;
  }
}

export type GrantFreezeResult =
  | { ok: true; day: string }
  | { ok: false; reason: "alreadyFrozen" | "unavailable" };

export async function grantStreakFreeze(
  userId: string,
  now: Date = new Date(),
): Promise<GrantFreezeResult> {
  const day = dayKeyUTC(now);
  try {
    await prisma.streakFreeze.create({
      data: { userId, day, type: "granted", stampsCost: 0 },
    });
    return { ok: true, day };
  } catch (error) {
    const code =
      error instanceof Error ? (error as { code?: string }).code : undefined;
    if (code === "P2002") return { ok: false, reason: "alreadyFrozen" };
    if (code === "P2021") return { ok: false, reason: "unavailable" };
    throw error;
  }
}

export async function buyStreakFreeze(
  userId: string,
  now: Date = new Date(),
): Promise<BuyFreezeResult> {
  const day = dayKeyUTC(now);
  try {
    await prisma.$transaction(async (tx) => {
      await spendCredits(
        {
          userId,
          amount: STREAK_FREEZE_COST,
          description: `Bought a streak freeze for ${day}`,
        },
        tx,
      );
      await tx.streakFreeze.create({
        data: {
          userId,
          day,
          type: "purchased",
          stampsCost: STREAK_FREEZE_COST,
        },
      });
    });
    return { ok: true };
  } catch (error) {
    const code =
      error instanceof Error ? (error as { code?: string }).code : undefined;
    if (code === "INSUFFICIENT_CREDITS") {
      return {
        ok: false,
        error: `You need ${STREAK_FREEZE_COST} stamps to buy a freeze.`,
      };
    }
    if (code === "P2002") {
      return { ok: false, error: "You already have a freeze for today." };
    }
    if (code === "P2021") {
      return {
        ok: false,
        error: "Freezes are not available yet. Try again later.",
      };
    }
    throw error;
  }
}
