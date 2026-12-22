import { getActiveUser } from '@/lib/active-user';
import { getCurrentUserWithRole, hasRole } from '@/lib/org';
import { commentsEnabled, loadComments } from '@/lib/profile/comments';
import { findVisibleMaker } from '@/lib/profile/publicProfile';
import CommentsPanel from './CommentsPanel';

// a plain function, not a component: a signed out payload must not even name it
export async function commentsButton(username: string) {
  const viewer = await getActiveUser();
  if (!viewer) return null;
  const maker = await findVisibleMaker(username);
  if (!maker || maker.isPrivate || !(await commentsEnabled(maker.userId))) return null;
  const actor = await getCurrentUserWithRole();
  const comments = await loadComments(maker.userId, {
    id: viewer.id,
    isAdmin: Boolean(actor && hasRole(actor.role, 'ADMIN'))
  });
  return <CommentsPanel username={maker.username} comments={comments} />;
}
