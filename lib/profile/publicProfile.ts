import { createHash } from 'node:crypto';
import { unstable_cache } from 'next/cache';
import { getActiveUser } from '../active-user';
import { resolveAvatarSource, isHttpUrl } from '../avatar';
import { exploreRevalidateSeconds, exploreTag } from '../exploreCache';
import { prisma } from '../prisma';
import { isR2Enabled } from '../r2';
import { imagePublicBase, resolvePublicImageUrl } from '../r2-public-url';
import { isUploadPrefix } from '../upload-prefixes';
import { earnedAwardBadges, sortAwardBadges, type AwardBadgeId } from './awardBadges';
import { badgeFacts } from './badgeFacts';
import { badgePictures, type BadgePicture } from './badgePictures';
import { bannerFrom, type Banner } from './banners';
import { visibleEmoji } from './emoji';
import { accentFrom, linkLabel, safeProfileLink, type Accent } from './customise';
import { fontFrom, type FontId } from './fonts';
import { shippedProjectWhere } from './shipped';
import { emojiNamesIn, storedStickers, type StickerPlacement } from './stickers';
import { earnedTags, funTagFor } from './tags';
import { isUsernameFormat, normalizeUsername } from './username';

export const profileProjectLimit = 60;

export type PublicProject = {
  name: string;
  pictureUrl: string | null;
  codeUrl: string | null;
  demoUrl: string | null;
};

export type PublicProfile = {
  username: string;
  // true only when the maker is looking at their own switched off page
  isPrivate: boolean;
  avatarUrl: string | null;
  bio: string | null;
  accent: Accent;
  banner: Banner;
  font: FontId;
  links: { label: string; url: string }[];
  badges: ({ id: AwardBadgeId } & BadgePicture)[];
  tags: {
    fun: string;
    earned: string[];
    awarded: { name: string; color: Accent }[];
  };
  projects: PublicProject[];
  stickers: StickerPlacement[];
};

// only asked about a switched off page, to let its own maker in. any doubt means no
async function isViewer(userId: string): Promise<boolean> {
  try {
    return (await getActiveUser())?.id === userId;
  } catch {
    return false;
  }
}

// the single visibility rule: unknown, banned and someone else's switched off page are all just
// null. never cached
export async function findVisibleMaker(input: string) {
  const username = normalizeUsername(input);
  if (!isUsernameFormat(username)) return null;
  const profile = await prisma.makerProfile.findUnique({
    where: { username },
    select: {
      userId: true,
      isPublic: true,
      bio: true,
      links: true,
      accent: true,
      banner: true,
      font: true,
      funTag: true,
      stickers: true,
      user: {
        select: {
          bannedAt: true,
          image: true,
          slackId: true,
          profileBadgeAwards: { select: { badge: true } },
          profileTagAwards: {
            orderBy: { awardedAt: 'asc' },
            select: { tag: { select: { name: true, color: true } } }
          }
        }
      }
    }
  });
  if (!profile || profile.user.bannedAt) return null;
  if (!profile.isPublic && !(await isViewer(profile.userId))) return null;
  return {
    username,
    isPrivate: !profile.isPublic,
    userId: profile.userId,
    bio: profile.bio,
    accent: accentFrom(profile.accent),
    banner: bannerFrom(profile.banner),
    font: fontFrom(profile.font),
    links: profile.links.flatMap((link) => {
      const url = safeProfileLink(link);
      return url && !ownImageKey(url) ? [{ label: linkLabel(url), url }] : [];
    }),
    funTag: funTagFor(profile.funTag, profile.userId),
    // raw: what may be shown depends on the ship count, so it is filtered with the projects
    stickers: profile.stickers,
    awarded: profile.user.profileTagAwards.map(({ tag }) => ({
      name: tag.name,
      color: accentFrom(tag.color)
    })),
    givenBadges: profile.user.profileBadgeAwards.map(({ badge }) => badge),
    // server only: the source address can embed a slack id
    avatarSource: resolveAvatarSource(profile.user)
  };
}

async function queryProfileProjects(userId: string) {
  return prisma.project.findMany({
    where: {
      ...shippedProjectWhere(userId),
      profileHiddenBy: { none: { userId } }
    },
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    take: profileProjectLimit,
    select: {
      title: true,
      thumbnailUrl: true,
      githubUrl: true,
      demoUrl: true
    }
  });
}

export const listProfileProjects = unstable_cache(
  queryProfileProjects,
  ['profile-projects-shown'],
  {
  tags: [exploreTag],
  revalidate: exploreRevalidateSeconds
});

// the object key of a picture we host ourselves, or null for any outside address
export function ownImageKey(url: string | null): string | null {
  const resolved = resolvePublicImageUrl(url);
  if (!resolved) return null;
  const base = imagePublicBase();
  let key: string | null = null;
  if (resolved.startsWith('/api/images/')) key = resolved.slice('/api/images/'.length);
  else if (base && resolved.startsWith(`${base}/`)) key = resolved.slice(base.length + 1);
  if (!key) return null;
  const [prefix, owner, file, ...rest] = key.split('/');
  const valid =
    rest.length === 0 &&
    isUploadPrefix(prefix) &&
    /^[a-zA-Z0-9_-]+$/.test(owner ?? '') &&
    /^[a-f0-9]{32}\.webp$/.test(file ?? '');
  return valid ? key : null;
}

// stands in for the object key, which contains the uploader's user id
export function pictureToken(key: string): string {
  return createHash('sha256').update(key).digest('hex').slice(0, 24);
}

function publicLink(url: string | null): string | null {
  if (!url || !isHttpUrl(url) || ownImageKey(url)) return null;
  const parsed = new URL(url);
  return parsed.username || parsed.password ? null : url;
}

export async function getPublicProfile(input: string): Promise<PublicProfile | null> {
  const maker = await findVisibleMaker(input);
  if (!maker) return null;
  const rows = await listProfileProjects(maker.userId);
  const earned = earnedAwardBadges(await badgeFacts(maker.userId));
  const badges = sortAwardBadges([...maker.givenBadges, ...earned]);
  const looks = await badgePictures(badges);
  // asked on every view, so a blocked emoji goes at once
  const emoji = await visibleEmoji(emojiNamesIn(maker.stickers));
  const path = `/u/${maker.username}`;
  const canServePictures = isR2Enabled();
  return {
    username: maker.username,
    isPrivate: maker.isPrivate,
    avatarUrl: maker.avatarSource ? `${path}/avatar` : null,
    bio: maker.bio,
    accent: maker.accent,
    banner: bannerFrom(maker.banner),
    font: maker.font,
    links: maker.links,
    badges: badges.map((id) => ({
      id,
      ...(looks.get(id) ?? { pictureUrl: null, credit: null })
    })),
    tags: {
      fun: maker.funTag,
      earned: earnedTags(rows.length),
      awarded: maker.awarded
    },
    stickers: storedStickers(maker.stickers, rows.length, new Set(emoji?.keys())),
    projects: rows.map((row) => {
      const key = canServePictures ? ownImageKey(row.thumbnailUrl) : null;
      return {
        name: row.title,
        pictureUrl: key ? `${path}/picture/${pictureToken(key)}` : null,
        codeUrl: publicLink(row.githubUrl),
        demoUrl: publicLink(row.demoUrl)
      };
    })
  };
}
