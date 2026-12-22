'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/prisma';
import { awardBadgeNames, isAwardBadge } from '@/lib/profile/awardBadges';
import { auditBadge, badgeAdmin, badgeAdminOnly } from '@/lib/profile/badgeAdmin';
import { normalizeUsername } from '@/lib/profile/username';
import type { AdminFormState } from './admin';

const atOnceLimit = 50;

async function findHolders(inputs: FormDataEntryValue[]) {
  const usernames = [...new Set(inputs.map((input) => normalizeUsername(String(input))))];
  if (usernames.length === 0 || usernames.length > atOnceLimit) return [];
  return prisma.makerProfile.findMany({
    where: { username: { in: usernames } },
    select: { userId: true, username: true }
  });
}

export async function giveBadgeAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await badgeAdmin();
  if (!actor) return { error: badgeAdminOnly };
  const badge = String(formData.get('badge') ?? '');
  if (!isAwardBadge(badge)) return { error: 'Pick a badge.' };
  const holders = await findHolders(formData.getAll('username'));
  if (holders.length === 0) return { error: `Pick 1 to ${atOnceLimit} makers.` };
  const created = await prisma.profileBadgeAward.createManyAndReturn({
    data: holders.map(({ userId }) => ({ userId, badge, awardedById: actor.id })),
    skipDuplicates: true,
    select: { userId: true }
  });
  const fresh = new Set(created.map((row) => row.userId));
  const given = holders.filter((holder) => fresh.has(holder.userId));
  if (given.length === 0) return { error: 'They already have that badge.' };
  const name = awardBadgeNames[badge];
  for (const holder of given) {
    await auditBadge(
      actor.id,
      badge,
      'PROFILE_BADGE_GIVEN',
      `Gave the ${name} badge to ${holder.username}`,
      holder
    );
  }
  revalidatePath('/admin/profileTags');
  return { ok: `${name} given to ${given.map((holder) => holder.username).join(', ')}.` };
}

export async function takeBadgeAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await badgeAdmin();
  if (!actor) return { error: badgeAdminOnly };
  const badge = String(formData.get('badge') ?? '');
  if (!isAwardBadge(badge)) return { error: 'Pick a badge.' };
  const [holder] = await findHolders([formData.get('username') ?? '']);
  if (!holder) return { error: 'No maker has that username.' };
  const removed = await prisma.profileBadgeAward.deleteMany({
    where: { userId: holder.userId, badge }
  });
  if (removed.count === 0) return { error: `${holder.username} does not have that badge.` };
  await auditBadge(
    actor.id,
    badge,
    'PROFILE_BADGE_TAKEN',
    `Took the ${awardBadgeNames[badge]} badge from ${holder.username}`,
    holder
  );
  revalidatePath('/admin/profileTags');
  return { ok: `Taken from ${holder.username}.` };
}
