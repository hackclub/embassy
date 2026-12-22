import { authorName, slackNamesFor } from '@/app/(site)/me/explore/slackAuthors';
import { prisma } from '../prisma';
import { commentListLimit } from './commentLimits';

export type ProfileCommentView = {
  id: string;
  author: string;
  body: string;
  date: string;
  own: boolean;
  canDelete: boolean;
};

// a banned author's words disappear with them, and come back if the ban is lifted
export function visibleCommentWhere(profileUserId: string) {
  return { profileUserId, deletedAt: null, author: { bannedAt: null } };
}

export async function commentsEnabled(profileUserId: string): Promise<boolean> {
  const profile = await prisma.makerProfile.findUnique({
    where: { userId: profileUserId },
    select: { commentsEnabled: true }
  });
  return profile?.commentsEnabled ?? false;
}

export async function loadComments(
  profileUserId: string,
  viewer: { id: string; isAdmin: boolean }
): Promise<ProfileCommentView[]> {
  const rows = await prisma.profileComment.findMany({
    where: visibleCommentWhere(profileUserId),
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: commentListLimit,
    select: {
      id: true,
      authorId: true,
      body: true,
      createdAt: true,
      author: { select: { slackId: true, makerProfile: { select: { username: true, isPublic: true } } } }
    }
  });
  const names = await slackNamesFor(rows.map((row) => row.author.slackId));
  return rows.map((row) => {
    const own = row.authorId === viewer.id;
    const page = row.author.makerProfile;
    return {
      id: row.id,
      // the name of a private page stays private
      author: page?.isPublic ? page.username : authorName(row.author, names),
      body: row.body,
      date: row.createdAt.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC'
      }),
      own,
      canDelete: own || viewer.isAdmin || profileUserId === viewer.id
    };
  });
}
