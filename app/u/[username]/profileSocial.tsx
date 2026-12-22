import { getActiveUser } from '@/lib/active-user';
import { findVisibleMaker } from '@/lib/profile/publicProfile';
import { socialCounts, viewerSocial } from '@/lib/profile/social';
import SocialButtons from './SocialButtons';

// read on every request: the viewer's own state must not end up in anything cached
export async function profileSocial(username: string) {
  const maker = await findVisibleMaker(username);
  if (!maker || maker.isPrivate) return null;
  const viewer = await getActiveUser();
  const own = viewer?.id === maker.userId;
  const [counts, mine] = await Promise.all([
    socialCounts(maker.userId),
    viewer && !own ? viewerSocial(maker.userId, viewer.id) : null
  ]);
  return (
    <SocialButtons
      username={maker.username}
      {...counts}
      viewer={own ? 'own' : (mine ?? 'signedOut')}
    />
  );
}
