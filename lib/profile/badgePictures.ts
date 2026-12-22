import { prisma } from '../prisma';
import { isR2Enabled } from '../r2';
import type { AwardBadgeId } from './awardBadges';
import { ownImageKey, pictureToken } from './publicProfile';

export type BadgePicture = { pictureUrl: string | null; credit: string | null };

// the address never carries the storage key, which holds the uploader's user id
export async function badgePictures(ids: readonly AwardBadgeId[]) {
  const looks = new Map<string, BadgePicture>();
  if (ids.length === 0 || !isR2Enabled()) return looks;
  const rows = await prisma.profileBadgePicture.findMany({
    where: { badge: { in: [...ids] } },
    select: { badge: true, imageUrl: true, credit: true }
  });
  for (const { badge, imageUrl, credit } of rows) {
    const key = ownImageKey(imageUrl);
    if (!key) continue;
    const pictureUrl = `/u/badgePictures/${badge}?v=${pictureToken(key)}`;
    looks.set(badge, { pictureUrl, credit });
  }
  return looks;
}
