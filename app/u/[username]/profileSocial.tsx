import { getActiveUser } from '@/lib/active-user';
import { findVisibleMaker } from '@/lib/profile/publicProfile';
import { followerCount, isFollowing } from '@/lib/profile/social';
import SocialButtons from './SocialButtons';

// read on every request: the viewer's own state must not end up in anything cached
export async function profileSocial(username: string) {
  const maker = await findVisibleMaker(username);
  if (!maker || maker.isPrivate) return null;
  const viewer = await getActiveUser();
  const own = viewer?.id === maker.userId;
  const [followers, followed] = await Promise.all([
    followerCount(maker.userId),
    viewer && !own ? isFollowing(maker.userId, viewer.id) : false
  ]);
  return (
    <SocialButtons
      username={maker.username}
      followers={followers}
      viewer={own ? 'own' : viewer ? { followed } : 'signedOut'}
    />
  );
}
