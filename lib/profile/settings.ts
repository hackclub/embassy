import { prisma } from '../prisma';
import { bannerFrom } from './banners';
import { accentFrom } from './customise';
import { fontFrom } from './fonts';
import { shippedProjectWhere } from './shipped';
import { funTagFor, nextRollAt } from './tags';

export async function loadProfileSettings(userId: string) {
  const [profile, projects] = await Promise.all([
    prisma.makerProfile.findUnique({
      where: { userId },
      select: {
        username: true,
        isPublic: true,
        hiddenByStaffAt: true,
        bio: true,
        links: true,
        accent: true,
        banner: true,
        font: true,
        funTag: true,
        funTagRolledAt: true,
        commentsEnabled: true
      }
    }),
    prisma.project.findMany({
      // the same rule as the public page, so comparing the two tells nothing
      where: shippedProjectWhere(userId),
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        title: true,
        profileHiddenBy: { where: { userId }, select: { projectId: true } }
      }
    })
  ]);
  return {
    profile: profile && {
      username: profile.username,
      isPublic: profile.isPublic,
      hiddenByStaff: profile.hiddenByStaffAt !== null,
      commentsEnabled: profile.commentsEnabled,
      bio: profile.bio ?? '',
      links: profile.links,
      accent: accentFrom(profile.accent),
      banner: bannerFrom(profile.banner),
      font: fontFrom(profile.font),
      funTag: funTagFor(profile.funTag, userId),
      canReroll: nextRollAt(profile.funTagRolledAt) === null
    },
    projects: projects.map((project) => ({
      id: project.id,
      title: project.title,
      hidden: project.profileHiddenBy.length > 0
    }))
  };
}
