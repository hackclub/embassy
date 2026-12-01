import { prisma } from "@/lib/prisma";
import { requireAdminPage } from "@/lib/guards";
import { hasPIIAccess } from "@/lib/org";
import { nameSelectFor, slackNamesFor, viewerName } from "@/lib/viewerNames";
import HomeAdminClient from "./HomeAdminClient";

export default async function AdminHomePage() {
  const actor = await requireAdminPage();
  const canViewNames = hasPIIAccess(actor.role);

  const [banners, pinnedProjects] = await Promise.all([
    prisma.homeBanner.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.project.findMany({
      where: { pinnedAt: { not: null } },
      orderBy: { pinnedAt: "desc" },
      select: {
        id: true,
        title: true,
        flaggedAt: true,
        user: { select: nameSelectFor(canViewNames) },
      },
    }),
  ]);

  const slackNames = await slackNamesFor(pinnedProjects.map((project) => project.user.slackId));

  return (
    <HomeAdminClient
      banners={banners.map((banner) => ({
        id: banner.id,
        title: banner.title,
        body: banner.body,
        tone: banner.tone,
        linkUrl: banner.linkUrl,
        linkLabel: banner.linkLabel,
        isActive: banner.isActive,
      }))}
      pinnedProjects={pinnedProjects.map((project) => ({
        id: project.id,
        title: project.title,
        makerName: viewerName(project.user, slackNames, canViewNames),
        isFlagged: project.flaggedAt !== null,
      }))}
    />
  );
}
