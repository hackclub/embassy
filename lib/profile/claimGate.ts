import { prisma } from '../prisma';

// any failure means no pop-up: a broken lookup must never lock someone out of their pages
export async function shouldAskForUsername(userId: string): Promise<boolean> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { bannedAt: true, makerProfile: { select: { userId: true } } }
    });
    return Boolean(user && !user.bannedAt && !user.makerProfile);
  } catch {
    return false;
  }
}
