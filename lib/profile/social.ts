import { prisma } from '../prisma';

// numbers only: who liked or followed is never read out of these tables
export async function socialCounts(profileUserId: string) {
  const [likes, followers] = await Promise.all([
    prisma.profileLike.count({ where: { profileUserId, liker: { bannedAt: null } } }),
    prisma.makerFollow.count({
      where: { followedId: profileUserId, follower: { bannedAt: null } }
    })
  ]);
  return { likes, followers };
}

export async function viewerSocial(profileUserId: string, viewerId: string) {
  const [liked, followed] = await Promise.all([
    prisma.profileLike.count({ where: { likerId: viewerId, profileUserId } }),
    prisma.makerFollow.count({ where: { followerId: viewerId, followedId: profileUserId } })
  ]);
  return { liked: liked > 0, followed: followed > 0 };
}
