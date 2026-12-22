'use server';

import { revalidatePath } from 'next/cache';
import { getActiveUser } from '@/lib/active-user';
import { auditLog } from '@/lib/audit';
import { getCurrentUserWithRole, hasRole } from '@/lib/org';
import { prisma } from '@/lib/prisma';
import { commentMaxLength } from '@/lib/profile/commentLimits';
import { commentsEnabled, visibleCommentWhere } from '@/lib/profile/comments';
import { findVisibleMaker } from '@/lib/profile/publicProfile';
import { checkPublicText } from '@/lib/profile/publicText';
import { RATE_LIMITS, rateLimitIdentifier } from '@/lib/rate-limit';

export type CommentState = { ok?: string; error?: string };

const signInAgain = 'You need to sign in again.';
const gone = 'That comment is no longer there.';

export async function postCommentAction(
  _previous: CommentState,
  formData: FormData
): Promise<CommentState> {
  const user = await getActiveUser();
  if (!user) return { error: signInAgain };
  const check = checkPublicText(String(formData.get('body') ?? ''), {
    maxLength: commentMaxLength,
    noun: 'comment',
    noLinks: true
  });
  if (!check.ok) return { error: check.error };
  if (!check.text) return { error: 'Write something first.' };
  const maker = await findVisibleMaker(String(formData.get('username') ?? ''));
  if (!maker || maker.isPrivate) return { error: 'This page is not there any more.' };
  if (!(await commentsEnabled(maker.userId))) return { error: 'Comments are off.' };
  const quota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.profileComment);
  if (!quota.allowed) return { error: 'Slow down. Try again in a few minutes.' };
  await prisma.profileComment.create({
    data: { profileUserId: maker.userId, authorId: user.id, body: check.text }
  });
  revalidatePath(`/u/${maker.username}`);
  return { ok: 'Posted.' };
}

export async function deleteCommentAction(
  _previous: CommentState,
  formData: FormData
): Promise<CommentState> {
  const user = await getActiveUser();
  if (!user) return { error: signInAgain };
  const comment = await prisma.profileComment.findFirst({
    where: { id: String(formData.get('commentId') ?? ''), deletedAt: null },
    select: { id: true, authorId: true, profileUserId: true }
  });
  if (!comment) return { error: gone };

  const involved = comment.authorId === user.id || comment.profileUserId === user.id;
  if (!involved) {
    const actor = await getCurrentUserWithRole();
    if (!actor || !hasRole(actor.role, 'ADMIN')) return { error: 'You cannot delete that.' };
  }
  await prisma.profileComment.updateMany({
    where: { id: comment.id, deletedAt: null },
    data: { deletedAt: new Date(), deletedById: user.id }
  });
  if (!involved) {
    await auditLog({
      entityType: 'ProfileComment',
      entityId: comment.id,
      action: 'PROFILE_COMMENT_REMOVED',
      actor: user.id,
      actorType: 'ADMIN',
      description: 'Removed a profile comment from its page'
    });
  }
  revalidatePath('/u/[username]', 'page');
  return { ok: 'Deleted.' };
}

export async function reportCommentAction(
  _previous: CommentState,
  formData: FormData
): Promise<CommentState> {
  const user = await getActiveUser();
  if (!user) return { error: signInAgain };
  const quota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.profileReport);
  if (!quota.allowed) return { error: 'Too many reports. Try again later.' };
  const id = String(formData.get('commentId') ?? '');
  const comment = await prisma.profileComment.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, authorId: true, profileUserId: true }
  });
  if (!comment || comment.authorId === user.id) return { error: gone };
  // only what the reporter could actually be looking at
  const shown = await prisma.profileComment.findFirst({
    where: {
      ...visibleCommentWhere(comment.profileUserId),
      id,
      profileUser: {
        bannedAt: null,
        makerProfile: { is: { isPublic: true, commentsEnabled: true } }
      }
    },
    select: { id: true }
  });
  if (!shown) return { error: gone };
  try {
    await prisma.profileCommentReport.create({
      data: { commentId: comment.id, reporterId: user.id }
    });
  } catch (error) {
    if ((error as { code?: string }).code !== 'P2002') throw error;
  }
  return { ok: 'Reported.' };
}

export async function setCommentsEnabledAction(formData: FormData): Promise<void> {
  const user = await getActiveUser();
  if (!user) return;
  const quota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.profileSwitch);
  if (!quota.allowed) return;
  await prisma.makerProfile.updateMany({
    where: { userId: user.id },
    data: { commentsEnabled: formData.get('commentsEnabled') === 'true' }
  });
  revalidatePath('/me/settings');
  revalidatePath('/u/[username]', 'page');
}
