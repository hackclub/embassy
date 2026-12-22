'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auditLog } from '@/lib/audit';
import { getCurrentUserWithRole, hasRole } from '@/lib/org';
import { prisma } from '@/lib/prisma';
import { isAccent } from '@/lib/profile/customise';
import { validateTagName } from '@/lib/profile/tags';
import { normalizeUsername } from '@/lib/profile/username';
import type { AdminFormState } from './admin';

const notAllowed = 'Only admins can manage profile tags.';

async function requireAdmin() {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect('/api/auth/signin?callbackUrl=/admin/profileTags');
  return hasRole(actor.role, 'ADMIN') ? actor : null;
}

function isDuplicate(error: unknown) {
  return (error as { code?: string }).code === 'P2002';
}

async function audit(
  actorId: string,
  tagId: string,
  action: string,
  description: string,
  afterValue: unknown
) {
  await auditLog({
    entityType: 'ProfileTag',
    entityId: tagId,
    action,
    actor: actorId,
    actorType: 'ADMIN',
    description,
    afterValue
  });
  revalidatePath('/admin/profileTags');
}

async function findHolder(input: FormDataEntryValue | null) {
  const username = normalizeUsername(String(input ?? ''));
  const profile = await prisma.makerProfile.findUnique({
    where: { username },
    select: { userId: true }
  });
  return profile && { userId: profile.userId, username };
}

export async function createTagAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: notAllowed };
  const check = validateTagName(String(formData.get('name') ?? ''));
  if (!check.ok) return { error: check.error };
  const color = String(formData.get('color') ?? '');
  if (!isAccent(color)) return { error: 'Pick a colour from the list.' };
  const data = { name: check.name, color };
  try {
    const tag = await prisma.profileTag.create({
      data: { ...data, createdById: actor.id },
      select: { id: true }
    });
    await audit(
      actor.id,
      tag.id,
      'PROFILE_TAG_CREATED',
      `Profile tag "${data.name}" created`,
      data
    );
  } catch (error) {
    if (isDuplicate(error)) return { error: 'A tag with that name already exists.' };
    throw error;
  }
  return { ok: 'Tag created.' };
}

export async function giveTagAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: notAllowed };
  const tag = await prisma.profileTag.findUnique({
    where: { id: String(formData.get('tagId') ?? '') },
    select: { id: true, name: true }
  });
  if (!tag) return { error: 'Tag not found.' };
  const holder = await findHolder(formData.get('username'));
  if (!holder) return { error: 'No maker has that username.' };
  try {
    await prisma.profileTagAward.create({
      data: { userId: holder.userId, tagId: tag.id, awardedById: actor.id }
    });
  } catch (error) {
    if (isDuplicate(error)) return { error: `${holder.username} already has that tag.` };
    throw error;
  }
  await audit(
    actor.id,
    tag.id,
    'PROFILE_TAG_GIVEN',
    `Gave "${tag.name}" to ${holder.username}`,
    holder
  );
  return { ok: `Given to ${holder.username}.` };
}

export async function takeTagAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: notAllowed };
  const tag = await prisma.profileTag.findUnique({
    where: { id: String(formData.get('tagId') ?? '') },
    select: { id: true, name: true }
  });
  if (!tag) return { error: 'Tag not found.' };
  const holder = await findHolder(formData.get('username'));
  if (!holder) return { error: 'No maker has that username.' };
  const removed = await prisma.profileTagAward.deleteMany({
    where: { userId: holder.userId, tagId: tag.id }
  });
  if (removed.count === 0) return { error: `${holder.username} does not have that tag.` };
  await audit(
    actor.id,
    tag.id,
    'PROFILE_TAG_TAKEN',
    `Took "${tag.name}" from ${holder.username}`,
    holder
  );
  return { ok: `Taken from ${holder.username}.` };
}
