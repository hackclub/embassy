'use server';

import { revalidatePath } from 'next/cache';
import { getActiveUser } from '@/lib/active-user';
import { expireExplore } from '@/lib/exploreCache';
import { expireLeaderboard } from '@/lib/leaderboardCache';
import { prisma } from '@/lib/prisma';
import { claimUsername, isUsernameTaken, takenMessage } from '@/lib/profile/claim';
import { validateUsername } from '@/lib/profile/username';
import { RATE_LIMITS, rateLimitIdentifier } from '@/lib/rate-limit';

// canSkip lets the pop-up be put away when trying again cannot work right now
export type ClaimState = { username?: string; error?: string; canSkip?: boolean };

export type Availability = { free: boolean; message: string };

const signInAgain = 'You need to sign in again.';
const slowDown = 'Too many attempts. Try again later.';

function refresh() {
  revalidatePath('/me', 'layout');
  revalidatePath('/me/settings');
}

export async function checkUsernameAction(input: string): Promise<Availability> {
  const user = await getActiveUser();
  if (!user) return { free: false, message: signInAgain };
  const quota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.usernameCheck);
  if (!quota.allowed) return { free: false, message: 'Checking too fast. Wait a moment.' };
  const current = await prisma.makerProfile.findUnique({
    where: { userId: user.id },
    select: { username: true }
  });
  const check = validateUsername(String(input), current?.username);
  if (!check.ok) return { free: false, message: check.error };
  if (await isUsernameTaken(prisma, user.id, check.username)) {
    return { free: false, message: takenMessage };
  }
  return { free: true, message: `${check.username} is free.` };
}

export async function claimUsernameAction(
  _previous: ClaimState,
  formData: FormData
): Promise<ClaimState> {
  const user = await getActiveUser();
  if (!user) return { error: signInAgain };
  const quota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.usernameClaim);
  if (!quota.allowed) return { error: slowDown, canSkip: true };
  const result = await claimUsername(
    prisma,
    user.id,
    String(formData.get('username') ?? ''),
    new Date(),
    formData.get('visibility') === 'private' ? false : undefined
  );
  if (!result.ok) return { error: result.error };
  expireLeaderboard();
  refresh();
  return { username: result.username };
}

export async function setProfilePublicAction(formData: FormData): Promise<void> {
  const user = await getActiveUser();
  if (!user) return;
  const quota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.profileSwitch);
  if (!quota.allowed) return;
  const isPublic = formData.get('isPublic') === 'true';
  await prisma.makerProfile.updateMany({
    where: { userId: user.id, ...(isPublic ? { hiddenByStaffAt: null } : {}) },
    data: { isPublic }
  });
  expireLeaderboard();
  refresh();
}

export async function setProjectHiddenAction(formData: FormData): Promise<void> {
  const user = await getActiveUser();
  if (!user) return;
  const quota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.profileSwitch);
  if (!quota.allowed) return;
  const projectId = String(formData.get('projectId') ?? '');
  const project = await prisma.project.findFirst({
    where: { id: projectId, userId: user.id, deletedAt: null },
    select: { id: true }
  });
  if (!project) return;
  const key = { userId: user.id, projectId: project.id };
  if (formData.get('hidden') === 'true') {
    await prisma.profileHiddenProject.upsert({
      where: { userId_projectId: key },
      create: key,
      update: {}
    });
  } else {
    await prisma.profileHiddenProject.deleteMany({ where: key });
  }
  expireExplore();
  refresh();
}
