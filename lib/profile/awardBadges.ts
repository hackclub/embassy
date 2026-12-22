// lowest to highest. given by hand by admins only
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

export const shownAwardBadgeLimit = 4;

export function isAwardBadge(value: string): value is AwardBadgeId {
  return (awardBadgeIds as readonly string[]).includes(value);
}

export function sortAwardBadges(stored: string[]): AwardBadgeId[] {
  return [...awardBadgeIds].reverse().filter((id) => stored.includes(id));
}
