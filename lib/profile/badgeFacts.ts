import { YSWS_START_DATE } from '../constants';
import { longestStreak, qualifyingDays } from '../daily-streak';
import { prisma } from '../prisma';
import type { BadgeFacts } from './awardBadges';

// approved work only, by who shipped it, so teammates count too
export async function badgeFacts(userId: string): Promise<BadgeFacts> {
  const [ships, user] = await Promise.all([
    prisma.submission.findMany({
      where: {
        userId,
        status: 'ACCEPTED',
        project: { is: { deletedAt: null, permanentlyRejectedAt: null } }
      },
      select: {
        projectId: true,
        ariApprovedHours: true,
        aiProject: true,
        project: { select: { standoutAt: true } }
      }
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { hackatimeUid: true } })
  ]);
  if (ships.length === 0) {
    return { projects: 0, hours: 0, standouts: 0, bestStreak: 0, aiProjects: 0 };
  }
  const days = user?.hackatimeUid
    ? await prisma.hackatimeDay.findMany({
        where: { userId, hackatimeUid: user.hackatimeUid, day: { gte: YSWS_START_DATE } },
        select: { day: true, seconds: true }
      })
    : [];
  const secondsByDay = new Map(days.map(({ day, seconds }) => [day, seconds]));
  const standouts = ships.filter((ship) => ship.project?.standoutAt);
  const aiShips = ships.filter((ship) => ship.aiProject);
  return {
    projects: new Set(ships.map((ship) => ship.projectId)).size,
    // a second ship of a project stores only its new hours, so adding them up is right
    hours: ships.reduce((total, ship) => total + Math.max(0, ship.ariApprovedHours ?? 0), 0),
    standouts: new Set(standouts.map((ship) => ship.projectId)).size,
    bestStreak: longestStreak(qualifyingDays(secondsByDay)),
    aiProjects: new Set(aiShips.map((ship) => ship.projectId)).size
  };
}
