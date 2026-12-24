'use server';

import { revalidatePath } from 'next/cache';
import { auditLog } from '@/lib/audit';
import { prisma } from '@/lib/prisma';
import { badgeAdmin, badgeAdminOnly } from '@/lib/profile/badgeAdmin';
import type { AdminFormState } from './admin';

export async function setStandoutAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await badgeAdmin();
  if (!actor) return { error: badgeAdminOnly };
  const id = String(formData.get('projectId') ?? '');
  const standout = formData.get('standout') === 'true';
  const changed = await prisma.project.updateMany({
    where: standout
      ? { id, standoutAt: null, deletedAt: null, submissions: { some: { status: 'ACCEPTED' } } }
      : { id, standoutAt: { not: null } },
    data: { standoutAt: standout ? new Date() : null }
  });
  if (changed.count === 0) {
    return { error: standout ? 'Pick an approved project.' : 'It is not a standout any more.' };
  }
  await auditLog({
    entityType: 'Project',
    entityId: id,
    action: standout ? 'PROJECT_STANDOUT_SET' : 'PROJECT_STANDOUT_REMOVED',
    actor: actor.id,
    actorType: 'ADMIN',
    description: standout ? 'Marked the project as a standout' : 'Removed the standout mark'
  });
  revalidatePath('/admin/profileTags');
  return { ok: standout ? 'Marked as a standout.' : 'Removed.' };
}
