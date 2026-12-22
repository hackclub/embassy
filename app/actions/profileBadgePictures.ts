'use server';

import { revalidatePath } from 'next/cache';
import { MAX_IMAGE_BYTES } from '@/lib/image-upload';
import { prisma } from '@/lib/prisma';
import { awardBadgeNames, isAwardBadge } from '@/lib/profile/awardBadges';
import { auditBadge, badgeAdmin, badgeAdminOnly } from '@/lib/profile/badgeAdmin';
import { checkPublicText } from '@/lib/profile/publicText';
import { isR2Enabled, storeImageUpload } from '@/lib/r2';
import type { AdminFormState } from './admin';

const creditMaxLength = 40;
const badImage = 'Use a PNG, JPEG, WebP, GIF or AVIF image of at most 5 MB.';

export async function saveBadgePictureAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await badgeAdmin();
  if (!actor) return { error: badgeAdminOnly };
  const badge = String(formData.get('badge') ?? '');
  if (!isAwardBadge(badge)) return { error: 'Pick a badge.' };
  const credit = checkPublicText(String(formData.get('credit') ?? ''), {
    maxLength: creditMaxLength,
    noun: 'credit'
  });
  if (!credit.ok) return { error: credit.error };
  const file = formData.get('picture');
  let imageUrl: string | undefined;
  if (file instanceof File && file.size > 0) {
    if (!isR2Enabled()) return { error: 'Image uploads are not configured.' };
    if (file.size > MAX_IMAGE_BYTES || !file.type.startsWith('image/')) return { error: badImage };
    try {
      // re-encodes the bytes, so anything that is not really an image is refused
      imageUrl = await storeImageUpload({
        userId: actor.id,
        prefix: 'shop',
        body: Buffer.from(await file.arrayBuffer())
      });
    } catch {
      return { error: badImage };
    }
  }
  const data = { credit: credit.text || null, uploadedById: actor.id };
  if (imageUrl) {
    await prisma.profileBadgePicture.upsert({
      where: { badge },
      create: { badge, imageUrl, ...data },
      update: { imageUrl, ...data }
    });
  } else {
    const updated = await prisma.profileBadgePicture.updateMany({ where: { badge }, data });
    if (updated.count === 0) return { error: 'Choose a picture.' };
  }
  const name = awardBadgeNames[badge];
  await auditBadge(
    actor.id,
    badge,
    imageUrl ? 'PROFILE_BADGE_PICTURE_SET' : 'PROFILE_BADGE_CREDIT_SET',
    `Changed the ${name} badge ${imageUrl ? 'picture' : 'credit'}`,
    { credit: data.credit }
  );
  revalidatePath('/admin/profileTags');
  return { ok: 'Saved.' };
}

export async function removeBadgePictureAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await badgeAdmin();
  if (!actor) return { error: badgeAdminOnly };
  const badge = String(formData.get('badge') ?? '');
  if (!isAwardBadge(badge)) return { error: 'Pick a badge.' };
  const removed = await prisma.profileBadgePicture.deleteMany({ where: { badge } });
  if (removed.count === 0) return { error: 'There is no picture to remove.' };
  await auditBadge(
    actor.id,
    badge,
    'PROFILE_BADGE_PICTURE_REMOVED',
    `Removed the ${awardBadgeNames[badge]} badge picture`
  );
  revalidatePath('/admin/profileTags');
  return { ok: 'Removed.' };
}
