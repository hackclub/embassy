'use server';

import { revalidatePath } from 'next/cache';
import { getActiveUser } from '@/lib/active-user';
import { prisma } from '@/lib/prisma';
import { isBanner } from '@/lib/profile/banners';
import { listProfileProjects } from '@/lib/profile/publicProfile';
import { emojiForSave } from '@/lib/profile/emojiSave';
import { checkProfileInput } from '@/lib/profile/saveInput';
import { RATE_LIMITS, rateLimitIdentifier } from '@/lib/rate-limit';

export type CustomiseState = { ok?: string; error?: string };

const signInAgain = 'You need to sign in again.';

export type ProfileInput = {
  bio: string;
  links: string[];
  theme: { accent: string; banner: string; font: string };
  stickers: unknown;
};

// everything the editor saves, all or nothing. the maker is always the signed in one
export async function saveProfileAction(input: ProfileInput): Promise<CustomiseState> {
  const user = await getActiveUser();
  if (!user) return { error: signInAgain };
  const quota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.profileSave);
  if (!quota.allowed) return { error: 'Too many saves. Try again later.' };

  const projects = await listProfileProjects(user.id);
  const emoji = await emojiForSave(user.id, input?.stickers);
  const checked = checkProfileInput(input, projects.length, emoji.allowed);
  if (!checked.ok) return { error: checked.error };
  if (!isBanner(checked.data.banner))
    return { error: 'Pick a banner from the list.' };

  const saved = await prisma.makerProfile.updateMany({
    where: { userId: user.id },
    data: { ...checked.data, stickers: emoji.withKept(checked.data.stickers) }
  });
  if (saved.count === 0) return { error: 'Claim a username first.' };
  revalidatePath('/me/settings');
  revalidatePath('/u/[username]', 'page');
  return { ok: 'Saved.' };
}
