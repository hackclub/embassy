import { prisma } from '../prisma';

// who followed is never read out
export function followerCount(profileUserId: string): Promise<number> {
  return prisma.makerFollow.count({
    where: { followedId: profileUserId, follower: { bannedAt: null } }
  });
}

export async function isFollowing(profileUserId: string, viewerId: string): Promise<boolean> {
  const rows = await prisma.makerFollow.count({
    where: { followerId: viewerId, followedId: profileUserId }
  });
  return rows > 0;
}
