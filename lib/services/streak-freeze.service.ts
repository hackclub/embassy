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
import { auditLog } from "@/lib/audit";

export const STREAK_FREEZE_COST = 3;
export const FREE_FREEZE_TYPE = "free";
export const GRANTED_FREEZE_TYPE = "granted";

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
  frozenDays?: ReadonlySet<string>,
): boolean {
  if (qualifying.has(missedDay)) return false;
  // a frozen day keeps the run alive, so the next missed day can be covered too
  return currentStreak(qualifying, missedDay, frozenDays) > 0;
}

export type StreakFreezeCount = { remaining: number; used: number };

export function freezeBalance(input: {
  freeUsed: boolean;
  grantedTotal: number;
  grantedUsed: number;
}): number {
  const granted = Math.max(0, input.grantedTotal - input.grantedUsed);
  return (input.freeUsed ? 0 : 1) + granted;
}

// purchased freezes cover the day they are bought, so the freezes a user can
// hold in reserve are the free one they have not used plus staff grants not yet spent.
export async function streakFreezeCount(
  userId: string,
): Promise<StreakFreezeCount> {
  try {
    const [rows, granted] = await Promise.all([
      prisma.streakFreeze.findMany({
        where: { userId },
        select: { type: true },
      }),
      prisma.streakFreezeGrant.aggregate({
        where: { userId },
        _sum: { count: true },
      }),
    ]);
    const remaining = freezeBalance({
      freeUsed: rows.some((row) => row.type === FREE_FREEZE_TYPE),
      grantedTotal: granted._sum.count ?? 0,
      grantedUsed: rows.filter((row) => row.type === GRANTED_FREEZE_TYPE)
        .length,
    });
    return { remaining, used: rows.length };
  } catch (error) {
    if (isMissingTable(error)) return { remaining: 1, used: 0 };
    throw error;
  }
}

async function grantedBalances(
  userIds: readonly string[],
): Promise<Map<string, number>> {
  const [granted, spent] = await Promise.all([
    prisma.streakFreezeGrant.groupBy({
      by: ["userId"],
      where: { userId: { in: [...userIds] } },
      _sum: { count: true },
    }),
    prisma.streakFreeze.groupBy({
      by: ["userId"],
      where: { userId: { in: [...userIds] }, type: GRANTED_FREEZE_TYPE },
      _count: { _all: true },
    }),
  ]);
  const spentByUser = new Map(spent.map((row) => [row.userId, row._count._all]));
  return new Map(
    granted.map((row) => [
      row.userId,
      Math.max(0, (row._sum.count ?? 0) - (spentByUser.get(row.userId) ?? 0)),
    ]),
  );
}

export type GrantFreezeResult =
  | { ok: true; duplicate: boolean; balance: StreakFreezeCount }
  | { ok: false; error: string };

export async function grantStreakFreezes(input: {
  userId: string;
  count: number;
  messageKey: string;
  grantedByUserId: string;
  grantedBySlackId: string;
}): Promise<GrantFreezeResult> {
  if (!Number.isInteger(input.count) || input.count < 1) {
    return { ok: false, error: "A grant needs at least one freeze." };
  }
  let duplicate = false;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.streakFreezeGrant.create({
        data: {
          userId: input.userId,
          count: input.count,
          messageKey: input.messageKey,
          grantedBy: input.grantedByUserId,
        },
      });
      await auditLog(
        {
          entityType: "StreakFreezeGrant",
          entityId: input.userId,
          action: "STREAK_FREEZE_GRANTED",
          actor: input.grantedByUserId,
          actorType: "ADMIN",
          afterValue: { count: input.count, messageKey: input.messageKey },
          description: `Granted ${input.count} streak freeze(s) from Slack (${input.grantedBySlackId})`,
        },
        tx,
      );
    });
  } catch (error) {
    const code =
      error instanceof Error ? (error as { code?: string }).code : undefined;
    if (code === "P2021") {
      return { ok: false, error: "Freezes are not available yet. Try again later." };
    }
    if (code !== "P2002") throw error;
    duplicate = true;
  }
  return { ok: true, duplicate, balance: await streakFreezeCount(input.userId) };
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
    const rows = await prisma.streakFreeze.findMany({
      where: { userId },
      select: { day: true, type: true },
    });
    const frozenDays = new Set(rows.map((row) => row.day));
    if (frozenDays.has(missedDay)) return false;
    const freeUsed = rows.some((row) => row.type === FREE_FREEZE_TYPE);
    if (freeUsed && !(await grantedBalances([userId])).get(userId)) {
      return false;
    }

    const secondsByDay = await queryUserSecondsByDay(userId);
    const qualifying = qualifyingDays(secondsByDay, STREAK_DAY_SECONDS);
    if (!deservesFreeFreeze(qualifying, missedDay, frozenDays)) return false;

    await prisma.streakFreeze.create({
      data: {
        userId,
        day: missedDay,
        type: freeUsed ? GRANTED_FREEZE_TYPE : FREE_FREEZE_TYPE,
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

// synced time can lag behind, so a freeze may have been spent on a day that was coded
async function releaseUnneededFreezes(
  byUser: ReadonlyMap<string, ReadonlyMap<string, number>>,
): Promise<void> {
  const applied = await prisma.streakFreeze.findMany({
    where: { userId: { in: [...byUser.keys()] }, isAutoApplied: true },
    select: { id: true, userId: true, day: true },
  });
  const unneeded = applied.filter(
    (row) => (byUser.get(row.userId)?.get(row.day) ?? 0) >= STREAK_DAY_SECONDS,
  );
  if (unneeded.length === 0) return;
  await prisma.streakFreeze.deleteMany({
    where: { id: { in: unneeded.map((row) => row.id) } },
  });
}

export async function applyFreeFreezes(
  now: Date = new Date(),
): Promise<number> {
  const missedDay = missedDayKey(now);
  try {
    const byUser = await querySecondsByUserDay();
    if (byUser.size === 0) return 0;
    await releaseUnneededFreezes(byUser);

    const userIds = [...byUser.keys()];
    const [frozenByUser, usedFree] = await Promise.all([
      freezeDaysByUser(userIds),
      prisma.streakFreeze.findMany({
        where: { userId: { in: userIds }, type: FREE_FREEZE_TYPE },
        select: { userId: true },
      }),
    ]);
    const freeUsers = new Set(usedFree.map((row) => row.userId));
    const deserving = userIds.filter((userId) => {
      const frozenDays = frozenByUser.get(userId);
      if (frozenDays?.has(missedDay)) return false;
      const qualifying = qualifyingDays(
        byUser.get(userId) ?? new Map<string, number>(),
        STREAK_DAY_SECONDS,
      );
      return deservesFreeFreeze(qualifying, missedDay, frozenDays);
    });
    const needGranted = deserving.filter((userId) => freeUsers.has(userId));
    const balances =
      needGranted.length > 0
        ? await grantedBalances(needGranted)
        : new Map<string, number>();
    const candidates = deserving.filter(
      (userId) => !freeUsers.has(userId) || (balances.get(userId) ?? 0) > 0,
    );
    if (candidates.length === 0) return 0;

    const { count } = await prisma.streakFreeze.createMany({
      data: candidates.map((userId) => ({
        userId,
        day: missedDay,
        type: freeUsers.has(userId) ? GRANTED_FREEZE_TYPE : FREE_FREEZE_TYPE,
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

export async function buyStreakFreeze(
  userId: string,
  now: Date = new Date(),
): Promise<BuyFreezeResult> {
  const day = dayKeyUTC(now);
  const secondsByDay = await queryUserSecondsByDay(userId);
  if ((secondsByDay.get(day) ?? 0) >= STREAK_DAY_SECONDS) {
    return { ok: false, error: "Today already counts, so you don't need a freeze." };
  }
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
