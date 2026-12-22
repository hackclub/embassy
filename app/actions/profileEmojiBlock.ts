'use server';

import { revalidatePath } from 'next/cache';
import { auditLog } from '@/lib/audit';
import { prisma } from '@/lib/prisma';
import { badgeAdmin } from '@/lib/profile/badgeAdmin';
import { emojiNamePattern } from '@/lib/profile/emoji';
import type { AdminFormState } from './admin';

const adminOnly = 'Only admins can manage blocked emoji.';

const nameFrom = (formData: FormData) =>
  String(formData.get('name') ?? '')
    .trim()
    .toLowerCase()
    .replace(/^:|:$/g, '');

async function record(actorId: string, name: string, action: string, description: string) {
  await auditLog({
    entityType: 'ProfileEmoji',
    entityId: name,
    action,
    actor: actorId,
    actorType: 'ADMIN',
    description
  });
  revalidatePath('/admin/profileTags');
}

export async function blockEmojiAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await badgeAdmin();
  if (!actor) return { error: adminOnly };
  const name = nameFrom(formData);
  if (!emojiNamePattern.test(name)) return { error: 'Type an emoji name, like yay.' };
  await prisma.profileEmojiBlock.upsert({
    where: { name },
    create: { name, blockedById: actor.id },
    update: {}
  });
  await record(actor.id, name, 'PROFILE_EMOJI_BLOCKED', `Blocked the :${name}: emoji`);
  return { ok: `Blocked :${name}:.` };
}

export async function unblockEmojiAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await badgeAdmin();
  if (!actor) return { error: adminOnly };
  const name = nameFrom(formData);
  const removed = await prisma.profileEmojiBlock.deleteMany({ where: { name } });
  if (removed.count === 0) return { error: 'That emoji is not blocked.' };
  await record(actor.id, name, 'PROFILE_EMOJI_UNBLOCKED', `Unblocked the :${name}: emoji`);
  return { ok: 'Unblocked.' };
}
