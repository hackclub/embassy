import { getActiveUser } from '@/lib/active-user';
import { badgeFacts } from '@/lib/profile/badgeFacts';
import { emojiSearchOn } from '@/lib/profile/emoji';
import { medalsToGo } from '@/lib/profile/medalLines';
import type { PublicProfile } from '@/lib/profile/publicProfile';
import { loadProfileSettings } from '@/lib/profile/settings';
import type { OwnerData } from './editor/draft';

// null for everyone but the signed in maker whose page this is
export async function loadOwner({
  username,
  badges
}: Pick<PublicProfile, 'username' | 'badges'>): Promise<OwnerData | null> {
  const user = await getActiveUser();
  if (!user) return null;
  const settings = await loadProfileSettings(user.id);
  if (settings.profile?.username !== username) return null;
  return {
    links: settings.profile.links,
    projects: settings.projects,
    emojiSearch: emojiSearchOn(),
    medalsToGo: medalsToGo(
      await badgeFacts(user.id),
      badges.map(({ id }) => id)
    )
  };
}
