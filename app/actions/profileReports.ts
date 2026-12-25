'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auditLog } from '@/lib/audit';
import { getCurrentUserWithRole, hasRole } from '@/lib/org';
import { expireLeaderboard } from '@/lib/leaderboardCache';
import { prisma } from '@/lib/prisma';
import { normalizeUsername } from '@/lib/profile/username';
import type { AdminFormState } from './admin';

const notAllowed = 'Only admins can handle profile reports.';

async function requireAdmin() {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect('/api/auth/signin?callbackUrl=/admin/profileReports');
  return hasRole(actor.role, 'ADMIN') ? actor : null;
}

function resolveReports(commentId: string, adminId: string) {
  return prisma.profileCommentReport.updateMany({
    where: { commentId, resolvedAt: null },
    data: { resolvedAt: new Date(), resolvedById: adminId }
  });
}

function refresh() {
  revalidatePath('/admin/profileReports');
  revalidatePath('/u/[username]', 'page');
}

export async function removeReportedCommentAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: notAllowed };
  const commentId = String(formData.get('commentId') ?? '');
  const removed = await prisma.profileComment.updateMany({
    where: { id: commentId, deletedAt: null },
    data: { deletedAt: new Date(), deletedById: actor.id }
  });
  await resolveReports(commentId, actor.id);
  if (removed.count === 0) return { ok: 'That comment was already gone.' };
  await auditLog({
    entityType: 'ProfileComment',
    entityId: commentId,
    action: 'PROFILE_COMMENT_REMOVED',
    actor: actor.id,
    actorType: 'ADMIN',
    description: 'Removed a reported profile comment'
  });
  refresh();
  return { ok: 'Comment removed.' };
}

export async function dismissReportsAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: notAllowed };
  const commentId = String(formData.get('commentId') ?? '');
  const resolved = await resolveReports(commentId, actor.id);
  if (resolved.count === 0) return { ok: 'Nothing left to dismiss.' };
  await auditLog({
    entityType: 'ProfileComment',
    entityId: commentId,
    action: 'PROFILE_REPORTS_DISMISSED',
    actor: actor.id,
    actorType: 'ADMIN',
    description: `Dismissed ${resolved.count} report(s) on a profile comment`
  });
  refresh();
  return { ok: 'Dismissed.' };
}

export async function setPageHiddenAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: notAllowed };
  const username = normalizeUsername(String(formData.get('username') ?? ''));
  const hide = formData.get('hide') === 'true';
  const profile = await prisma.makerProfile.findUnique({
    where: { username },
    select: { userId: true }
  });
  if (!profile) return { error: 'No maker has that username.' };
  await prisma.makerProfile.update({
    where: { userId: profile.userId },
    data: hide ? { isPublic: false, hiddenByStaffAt: new Date() } : { hiddenByStaffAt: null }
  });
  await auditLog({
    entityType: 'MakerProfile',
    entityId: profile.userId,
    action: hide ? 'PROFILE_PAGE_HIDDEN' : 'PROFILE_PAGE_UNLOCKED',
    actor: actor.id,
    actorType: 'ADMIN',
    description: `${hide ? 'Hid' : 'Unlocked'} the public page of ${username}`
  });
  expireLeaderboard();
  refresh();
  return {
    ok: hide
      ? `${username}'s page is hidden and they can't turn it back on.`
      : `${username} can turn their page back on in settings.`
  };
}

export async function clearProfileTextAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const actor = await requireAdmin();
  if (!actor) return { error: notAllowed };
  const username = normalizeUsername(String(formData.get('username') ?? ''));
  const profile = await prisma.makerProfile.findUnique({
    where: { username },
    select: { userId: true, bio: true, links: true }
  });
  if (!profile) return { error: 'No maker has that username.' };
  await prisma.makerProfile.update({
    where: { userId: profile.userId },
    data: { bio: null, links: [] }
  });
  await auditLog({
    entityType: 'MakerProfile',
    entityId: profile.userId,
    action: 'PROFILE_TEXT_CLEARED',
    actor: actor.id,
    actorType: 'ADMIN',
    description: `Cleared the bio and links of ${username}`,
    beforeValue: { bio: profile.bio, links: profile.links }
  });
  refresh();
  return { ok: `Cleared ${username}'s bio and links.` };
}
