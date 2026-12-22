import { redirect } from 'next/navigation';
import { auditLog } from '@/lib/audit';
import { getCurrentUserWithRole, hasRole } from '@/lib/org';

export const badgeAdminOnly = 'Only admins can manage badges.';

export async function badgeAdmin() {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect('/api/auth/signin?callbackUrl=/admin/profileTags');
  return hasRole(actor.role, 'ADMIN') ? actor : null;
}

export async function auditBadge(
  actorId: string,
  badge: string,
  action: string,
  description: string,
  afterValue?: unknown
) {
  await auditLog({
    entityType: 'ProfileBadge',
    entityId: badge,
    action,
    actor: actorId,
    actorType: 'ADMIN',
    description,
    afterValue
  });
}
