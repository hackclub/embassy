import { prisma } from "@/lib/prisma";
import { dayKeyUTC, recentDayKeys } from "@/lib/daily-streak";
import { spendCredits } from "@/lib/services/credits.service";

export const STREAK_FREEZE_COST = 3;

export type BuyFreezeResult = { ok: true } | { ok: false; error: string };

// a freeze covers a missed day, so it stays visible for the same two-day
// window that keeps a streak on the board.
export function freezeWindow(now: Date = new Date()): string[] {
  return recentDayKeys(now, 2);
}

export async function activeFreezeSet(
  userIds: readonly string[],
  now: Date = new Date(),
): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const rows = await prisma.streakFreeze.findMany({
    where: { userId: { in: [...userIds] }, day: { in: freezeWindow(now) } },
    select: { userId: true },
  });
  return new Set(rows.map((row) => row.userId));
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
    throw error;
  }
}
