import { randomInt } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  STREAK_DAY_SECONDS,
  dayKeyUTC,
  summariseStreak,
} from "@/lib/daily-streak";
import { querySecondsByUserDay } from "@/lib/hackatime-days";
import { freezeDaysByUser } from "@/lib/services/streak-freeze.service";
import { YSWS_START_DATE } from "@/lib/constants";
import { nameSelectFor, slackNamesFor } from "@/lib/viewerNames";

export type RaffleEntry = {
  userId: string;
  name: string;
  tickets: number;
};

export type RaffleDrawResult = {
  winner: RaffleEntry;
  winningTicket: number;
  totalTickets: number;
};

export async function getRaffleEntries(
  now: Date = new Date(),
): Promise<RaffleEntry[]> {
  const byUser = await querySecondsByUserDay();
  if (byUser.size === 0) return [];
  const todayKey = dayKeyUTC(now);
  const users = await prisma.user.findMany({
    where: { id: { in: [...byUser.keys()] } },
    select: { id: true, slackId: true },
  });
  const frozenByUser = await freezeDaysByUser([...byUser.keys()]);
  const slackNames = await slackNamesFor(users.map((u) => u.slackId));
  const nameById = new Map(
    users.map(
      (u) =>
        [
          u.id,
          (u.slackId && slackNames.get(u.slackId)) || "Anonymous",
        ] as const,
    ),
  );
  return [...byUser.entries()]
    .map(([userId, secondsByDay]) => {
      const { current } = summariseStreak(
        secondsByDay,
        todayKey,
        STREAK_DAY_SECONDS,
        frozenByUser.get(userId),
      );
      return {
        userId,
        name: nameById.get(userId) ?? "Anonymous",
        tickets: current,
      };
    })
    .filter((entry) => entry.tickets > 0)
    .sort((a, b) => b.tickets - a.tickets || a.name.localeCompare(b.name));
}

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

export async function getDrawForReview(id: string, canViewNames = false) {
  const draw = await prisma.raffleDraw.findUnique({
    where: { id },
    include: {
      createdBy: { select: { ...nameSelectFor(canViewNames), email: true } },
    },
  });
  if (!draw || !draw.winnerId) return null;
  const winner = await prisma.user.findUnique({
    where: { id: draw.winnerId },
    select: {
      id: true,
      email: true,
      slackId: true,
      hackatimeUid: true,
      hackatimeLinkedAt: true,
      createdAt: true,
    },
  });
  const days = winner?.hackatimeUid
    ? await prisma.hackatimeDay.findMany({
        where: {
          userId: draw.winnerId,
          hackatimeUid: winner.hackatimeUid,
          day: { gte: YSWS_START_DATE },
        },
        orderBy: { day: "desc" },
        take: 30,
        select: { day: true, seconds: true },
      })
    : [];
  return { draw, winner, days };
}

export async function getLatestDraft() {
  return prisma.raffleDraw.findFirst({
    where: { publishedAt: null },
    orderBy: { createdAt: "desc" },
  });
}

export async function publishRaffleDraw(id: string) {
  const openDraft = await prisma.raffleDraw.findFirst({
    where: { publishedAt: null },
    select: { id: true },
  });
  if (!openDraft || openDraft.id !== id) {
    throw new Error("That draw is not the open draft.");
  }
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
