import { getActiveUser } from '@/lib/active-user';
import { emojiSearchOn } from '@/lib/profile/emoji';
import { loadProfileSettings } from '@/lib/profile/settings';
import type { OwnerData } from './editor/draft';

// null for everyone but the signed in maker whose page this is
export async function loadOwner(username: string): Promise<OwnerData | null> {
  const user = await getActiveUser();
  if (!user) return null;
  const settings = await loadProfileSettings(user.id);
  if (settings.profile?.username !== username) return null;
  return {
    links: settings.profile.links,
    funTag: settings.profile.funTag,
    canReroll: settings.profile.canReroll,
    projects: settings.projects,
    emojiSearch: emojiSearchOn()
  };
}
