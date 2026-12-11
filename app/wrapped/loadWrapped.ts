import { unstable_cache } from "next/cache";
import { YSWS_START_DATE } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { summariseWrapped, type WrappedStats } from "./wrappedStats";

const loadRankedTotals = unstable_cache(
  async (): Promise<number[]> => {
    const groups = await prisma.hackatimeDay.groupBy({
      by: ["userId"],
      where: { day: { gte: YSWS_START_DATE }, user: { bannedAt: null } },
      _sum: { seconds: true },
    });
    return groups.map((group) => group._sum.seconds ?? 0).filter((seconds) => seconds > 0);
  },
  ["wrapped-ranked-totals"],
  { revalidate: 3600 }
);

export async function loadWrapped(userId: string): Promise<WrappedStats> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { hackatimeUid: true },
  });

  const [days, ships, projectsStarted, journalEntries, earned, orders, votes, referrals, rankedTotals] =
    await Promise.all([
      user?.hackatimeUid
        ? prisma.hackatimeDay.findMany({
            where: { userId, hackatimeUid: user.hackatimeUid, day: { gte: YSWS_START_DATE } },
            select: { day: true, seconds: true },
          })
        : [],
      prisma.submission.findMany({
        where: { userId, status: { notIn: ["DRAFT", "REJECTED"] } },
        select: {
          id: true,
          status: true,
          projectId: true,
          ariApprovedHours: true,
          hackatimeHours: true,
          creditsAwarded: true,
          project: { select: { title: true, deletedAt: true } },
        },
      }),
      prisma.project.count({ where: { userId, deletedAt: null } }),
      prisma.journalEntry.findMany({ where: { userId }, select: { content: true } }),
      prisma.creditTransaction.aggregate({
        where: { userId, type: "EARNED" },
        _sum: { amount: true },
      }),
      prisma.shopOrder.findMany({
        where: { userId },
        select: { quantity: true, creditsSpent: true, status: true, item: { select: { name: true } } },
      }),
      prisma.vote.count({ where: { userId } }),
      prisma.referral.count({ where: { referrerId: userId } }),
      loadRankedTotals(),
    ]);

  const ownSeconds = days.reduce((sum, row) => sum + row.seconds, 0);

  return summariseWrapped({
    days,
    // a deleted project keeps its approved hours but its title stays off the public share page
    ships: ships.map(({ project, ...ship }) => ({
      ...ship,
      projectTitle: project && !project.deletedAt ? project.title : null
    })),
    projectsStarted,
    journalEntries,
    stampsEarned: earned._sum.amount ?? 0,
    orders: orders.map(({ item, ...order }) => ({ ...order, itemName: item.name })),
    votes,
    referrals,
    usersAhead: rankedTotals.filter((seconds) => seconds > ownSeconds).length,
    usersRanked: rankedTotals.length,
  });
}
