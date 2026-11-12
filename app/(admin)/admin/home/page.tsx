import { prisma } from "@/lib/prisma";
import { requireAdminPage } from "@/lib/guards";
import HomeAdminClient from "./HomeAdminClient";

export default async function AdminHomePage() {
  await requireAdminPage();

  const [banners, pinnedProjects] = await Promise.all([
    prisma.homeBanner.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.project.findMany({
      where: { pinnedAt: { not: null } },
      orderBy: { pinnedAt: "desc" },
      select: {
        id: true,
        title: true,
        flaggedAt: true,
        user: { select: { displayName: true } },
      },
    }),
  ]);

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
        makerName: project.user.displayName,
        isFlagged: project.flaggedAt !== null,
      }))}
    />
  );
}
