// lowest to highest
const rankBadgeIds = ['flake', 'attache', 'envoy', 'consul', 'ambassador'] as const;

export const awardBadgeIds = [...rankBadgeIds, 'claude'] as const;

type RankBadgeId = (typeof rankBadgeIds)[number];

export type AwardBadgeId = (typeof awardBadgeIds)[number];

export const awardBadgeNames: Record<AwardBadgeId, string> = {
  flake: 'Flake',
  attache: 'Attaché',
  envoy: 'Envoy',
  consul: 'Consul',
  ambassador: 'Ambassador',
  claude: 'Claude'
};

export type BadgeFacts = {
  projects: number;
  hours: number;
  // projects an admin marked for their quality
  standouts: number;
  bestStreak: number;
  aiProjects: number;
};

export const badgePoints = { hour: 1, project: 5, standout: 20, streakDay: 1 };
export const countedStreakDays = 30;

// every badge also needs an approved project. an admin can still give any badge by hand
export const awardBadgeRules: Record<RankBadgeId, { points: number; standouts: number }> = {
  flake: { points: 0, standouts: 0 },
  attache: { points: 20, standouts: 0 },
  envoy: { points: 40, standouts: 0 },
  consul: { points: 80, standouts: 0 },
  ambassador: { points: 150, standouts: 1 }
};

type ScoreFacts = Omit<BadgeFacts, 'aiProjects'>;

export function badgeScore({ projects, hours, standouts, bestStreak }: ScoreFacts): number {
  return (
    hours * badgePoints.hour +
    projects * badgePoints.project +
    standouts * badgePoints.standout +
    Math.min(bestStreak, countedStreakDays) * badgePoints.streakDay
  );
}

export function earnedAwardBadges(facts: BadgeFacts): AwardBadgeId[] {
  if (facts.projects === 0) return [];
  const score = badgeScore(facts);
  const ranks: AwardBadgeId[] = rankBadgeIds.filter((id) => {
    const rule = awardBadgeRules[id];
    return score >= rule.points && facts.standouts >= rule.standouts;
  });
  return facts.aiProjects > 0 ? [...ranks, 'claude'] : ranks;
}

export function isAwardBadge(value: string): value is AwardBadgeId {
  return (awardBadgeIds as readonly string[]).includes(value);
}

export function sortAwardBadges(stored: string[]): AwardBadgeId[] {
  const ranksFirst: AwardBadgeId[] = [...[...rankBadgeIds].reverse(), 'claude'];
  return ranksFirst.filter((id) => stored.includes(id));
}
