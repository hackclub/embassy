import { prisma } from '@/lib/prisma';
import { isAwardBadge } from '@/lib/profile/awardBadges';
import { imageQuota, notFoundImage, proxyStoredImage } from '@/lib/profile/image';
import { ownImageKey } from '@/lib/profile/publicProfile';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ badge: string }> }) {
  const limited = await imageQuota(request);
  if (limited) return limited;
  const { badge } = await params;
  if (!isAwardBadge(badge)) return notFoundImage();
  const row = await prisma.profileBadgePicture.findUnique({
    where: { badge },
    select: { imageUrl: true }
  });
  const key = ownImageKey(row?.imageUrl ?? null);
  return key ? proxyStoredImage(key, false) : notFoundImage();
}
