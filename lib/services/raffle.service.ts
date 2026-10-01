import { randomInt } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  STREAK_DAY_SECONDS,
  dayKeyUTC,
  summariseStreak,
} from "@/lib/daily-streak";
import { querySecondsByUserDay } from "./streak-leaderboard.service";

export type RaffleEntry = {
  userId: string;
  name: string;
  /** Current streak in days. One ticket per day, per the raffle rules. */
  tickets: number;
};

export type RaffleDrawResult = {
  winner: RaffleEntry;
  /** 1-based position of the winning ticket in draw order. */
  winningTicket: number;
  totalTickets: number;
};

/**
 * Everyone holding an active streak, heaviest first. A maker with no current
 * streak holds no tickets and is excluded outright — the raffle rewards
 * showing up daily, not all-time totals.
 */
export async function getRaffleEntries(
  now: Date = new Date(),
): Promise<RaffleEntry[]> {
  const byUser = await querySecondsByUserDay();
  if (byUser.size === 0) return [];
  const todayKey = dayKeyUTC(now);
  const users = await prisma.user.findMany({
    where: { id: { in: [...byUser.keys()] } },
    select: { id: true, displayName: true },
  });
  const nameById = new Map(
    users.map((u) => [u.id, u.displayName ?? "Anonymous"] as const),
  );
  return [...byUser.entries()]
    .map(([userId, secondsByDay]) => {
      const { current } = summariseStreak(
        secondsByDay,
        todayKey,
        STREAK_DAY_SECONDS,
      );
      return {
        userId,
        name: nameById.get(userId) ?? "Anonymous",
        tickets: current,
      };
    })
    .filter((entry) => entry.tickets > 0)
    .sort(
      (a, b) => b.tickets - a.tickets || a.name.localeCompare(b.name),
    );
}

/**
 * Pure weighted draw over entries in order: the first `tickets` tickets belong
 * to entries[0], the next to entries[1], and so on. `rand` returns [0, 1);
 * production passes a crypto-backed source, tests inject fixed values.
 */
export function drawWinner(
  entries: RaffleEntry[],
  rand: () => number = () => randomInt(1 << 30) / (1 << 30),
): RaffleDrawResult {
  const totalTickets = entries.reduce((sum, e) => sum + e.tickets, 0);
  if (entries.length === 0 || totalTickets <= 0) {
    throw new Error("No eligible makers.");
  }
  const winningTicket = Math.floor(rand() * totalTickets) + 1;
  let cursor = 0;
  for (const entry of entries) {
    cursor += entry.tickets;
    if (winningTicket <= cursor) {
      return { winner: entry, winningTicket, totalTickets };
    }
  }
  // Unreachable: winningTicket <= totalTickets by construction.
  const last = entries[entries.length - 1]!;
  return { winner: last, winningTicket: totalTickets, totalTickets };
}

function toEntryJson(entries: RaffleEntry[]): unknown {
  return entries.map(({ userId, name, tickets }) => ({
    userId,
    name,
    tickets,
  }));
}

/** Draws and stores an unpublished draft for admin review. */
export async function createRaffleDraw(adminId: string) {
  const entries = await getRaffleEntries();
  const { winner, winningTicket, totalTickets } = drawWinner(entries);
  return prisma.raffleDraw.create({
    data: {
      createdById: adminId,
      entries: toEntryJson(entries) as Prisma.InputJsonValue,
      totalTickets,
      winnerId: winner.userId,
      winnerName: winner.name,
      winnerTickets: winner.tickets,
      winningTicket,
    },
  });
}

/** Everything an admin needs to verify a draft: the maker and their journals. */
export async function getDrawForReview(id: string) {
  const draw = await prisma.raffleDraw.findUnique({
    where: { id },
    include: {
      createdBy: { select: { displayName: true, email: true } },
    },
  });
  if (!draw || !draw.winnerId) return null;
  const [winner, journals] = await Promise.all([
    prisma.user.findUnique({
      where: { id: draw.winnerId },
      select: {
        id: true,
        displayName: true,
        email: true,
        slackId: true,
        hackatimeUid: true,
        hackatimeLinkedAt: true,
        createdAt: true,
      },
    }),
    prisma.journalEntry.findMany({
      where: { userId: draw.winnerId },
      orderBy: { entryDate: "desc" },
      take: 10,
      select: {
        id: true,
        title: true,
        content: true,
        entryDate: true,
        capturedSeconds: true,
        project: { select: { title: true } },
      },
    }),
  ]);
  return { draw, winner, journals };
}

export async function getLatestDraft() {
  return prisma.raffleDraw.findFirst({
    where: { publishedAt: null },
    orderBy: { createdAt: "desc" },
  });
}

export async function publishRaffleDraw(id: string) {
  return prisma.raffleDraw.update({
    where: { id, publishedAt: null },
    data: { publishedAt: new Date() },
  });
}

export async function discardRaffleDraw(id: string) {
  return prisma.raffleDraw.delete({ where: { id, publishedAt: null } });
}

export async function getLatestPublished() {
  return prisma.raffleDraw.findFirst({
    where: { publishedAt: { not: null } },
    orderBy: { publishedAt: "desc" },
  });
}

export async function getPublishedHistory(take = 10) {
  return prisma.raffleDraw.findMany({
    where: { publishedAt: { not: null } },
    orderBy: { publishedAt: "desc" },
    take,
  });
}
