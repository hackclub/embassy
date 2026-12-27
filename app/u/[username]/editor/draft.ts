import type { ProfileInput } from '@/app/actions/profileCustomise';
import { linkLabel, linkMaxCount, safeProfileLink } from '@/lib/profile/customise';
import type { Theme } from '@/lib/profile/decor';
import type { MedalToGo } from '@/lib/profile/medalLines';
import type { PublicProfile } from '@/lib/profile/publicProfile';
import type { StickerPlacement } from '@/lib/profile/stickers';

export type OwnerData = {
  links: string[];
  emojiSearch: boolean;
  medalsToGo: MedalToGo[];
  projects: { id: string; title: string; hidden: boolean }[];
};

export type Draft = {
  bio: string;
  links: string[];
  theme: Theme;
  stickers: StickerPlacement[];
};

export function draftFrom(profile: PublicProfile, owner: OwnerData): Draft {
  return {
    bio: profile.bio ?? '',
    links: Array.from({ length: linkMaxCount }, (_, index) => owner.links[index] ?? ''),
    theme: { accent: profile.accent, banner: profile.banner, font: profile.font },
    stickers: profile.stickers
  };
}

export function previewOf(profile: PublicProfile, draft: Draft): PublicProfile {
  return {
    ...profile,
    ...draft.theme,
    bio: draft.bio || null,
    stickers: draft.stickers,
    projects: profile.projects.map((project) => ({ ...project, pageUrl: null })),
    links: draft.links.flatMap((link) => {
      const url = safeProfileLink(link.trim());
      return url ? [{ label: linkLabel(url), url }] : [];
    })
  };
}

export function inputFrom(draft: Draft): ProfileInput {
  return {
    bio: draft.bio,
    links: draft.links,
    theme: draft.theme,
    stickers: draft.stickers
  };
}
