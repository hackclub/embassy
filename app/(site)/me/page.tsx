import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { pickGreeting } from "@/lib/pixel/greeting";
import HomeBanners from "./HomeBanners";
import MeTabs from "./MeTabs";
import PinnedProjects from "./PinnedProjects";

export default async function MeHome() {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const [dbUser, banners, pinnedProjects] = await Promise.all([
    prisma.user.findUnique({
      where: { id: user.id },
      select: { name: true, displayName: true },
    }),
    prisma.homeBanner.findMany({
      where: { isActive: true },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        title: true,
        body: true,
        tone: true,
        linkUrl: true,
        linkLabel: true,
      },
    }),
    prisma.project.findMany({
      where: { pinnedAt: { not: null }, flaggedAt: null },
      orderBy: { pinnedAt: "desc" },
      select: {
        id: true,
        title: true,
        description: true,
        thumbnailUrl: true,
        githubUrl: true,
        demoUrl: true,
        user: { select: { displayName: true } },
      },
    }),
  ]);
  const selfName = dbUser?.displayName ?? dbUser?.name ?? null;
  const firstName = selfName ? (selfName.split(" ")[0] ?? null) : null;

  return (
    <>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <h1 className="font-pixel-hackers noselect text-4xl leading-[0.9] text-govuk-black sm:text-5xl lg:text-6xl">
          {pickGreeting(new Date(), firstName)}
        </h1>
      </header>

      <MeTabs tone="cream" />

      <HomeBanners banners={banners} />

      <PinnedProjects
        projects={pinnedProjects.map((project) => ({
          id: project.id,
          title: project.title,
          description: project.description,
          thumbnailUrl: project.thumbnailUrl,
          githubUrl: project.githubUrl,
          demoUrl: project.demoUrl,
          makerName: project.user.displayName,
        }))}
      />
    </>
  );
}
