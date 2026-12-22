'use server';

import { revalidatePath } from 'next/cache';
import { getActiveUser } from '@/lib/active-user';
import { prisma } from '@/lib/prisma';
import { findVisibleMaker } from '@/lib/profile/publicProfile';
import { RATE_LIMITS, rateLimitIdentifier } from '@/lib/rate-limit';

export type SocialState = { error?: string };

async function changeSocial(
  username: string,
  change: (viewerId: string, makerId: string) => Promise<unknown>
): Promise<SocialState> {
  const user = await getActiveUser();
  if (!user) return { error: 'You need to sign in again.' };
  const quota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.profileSocial);
  if (!quota.allowed) return { error: 'Slow down. Try again in a few minutes.' };
  const maker = await findVisibleMaker(String(username));
  if (!maker || maker.isPrivate) return { error: 'This page is not there any more.' };
  if (maker.userId === user.id) return { error: 'That is your own page.' };
  await change(user.id, maker.userId);
  revalidatePath(`/u/${maker.username}`);
  return {};
}

// the wanted state is passed in, so a repeated call changes nothing
export async function setLikeAction(username: string, liked: boolean): Promise<SocialState> {
  return changeSocial(username, (likerId, profileUserId) =>
    liked === true
      ? prisma.profileLike.createMany({
          data: [{ likerId, profileUserId }],
          skipDuplicates: true
        })
      : prisma.profileLike.deleteMany({ where: { likerId, profileUserId } })
  );
}

export async function setFollowAction(username: string, followed: boolean): Promise<SocialState> {
  return changeSocial(username, (followerId, followedId) =>
    followed === true
      ? prisma.makerFollow.createMany({
          data: [{ followerId, followedId }],
          skipDuplicates: true
        })
      : prisma.makerFollow.deleteMany({ where: { followerId, followedId } })
  );
}
