// lowest to highest
export const awardBadgeIds = [
  'flake',
  'attache',
  'envoy',
  'consul',
  'ambassador'
] as const;

export type AwardBadgeId = (typeof awardBadgeIds)[number];

export const awardBadgeNames: Record<AwardBadgeId, string> = {
  flake: 'Flake',
  attache: 'Attaché',
  envoy: 'Envoy',
  consul: 'Consul',
  ambassador: 'Ambassador'
};

export type BadgeFacts = {
  projects: number;
  hours: number;
  // projects an admin marked for their quality
  standouts: number;
  bestStreak: number;
};

export const badgePoints = { hour: 1, project: 5, standout: 20, streakDay: 1 };
export const countedStreakDays = 30;

// every badge also needs an approved project. an admin can still give any badge by hand
export const awardBadgeRules: Record<AwardBadgeId, { points: number; standouts: number }> = {
  flake: { points: 0, standouts: 0 },
  attache: { points: 20, standouts: 0 },
  envoy: { points: 40, standouts: 0 },
  consul: { points: 80, standouts: 0 },
  ambassador: { points: 150, standouts: 1 }
};

export function badgeScore({ projects, hours, standouts, bestStreak }: BadgeFacts): number {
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
  return awardBadgeIds.filter((id) => {
    const rule = awardBadgeRules[id];
    return score >= rule.points && facts.standouts >= rule.standouts;
  });
}

export function isAwardBadge(value: string): value is AwardBadgeId {
  return (awardBadgeIds as readonly string[]).includes(value);
}

export function sortAwardBadges(stored: string[]): AwardBadgeId[] {
  return [...awardBadgeIds].reverse().filter((id) => stored.includes(id));
}
