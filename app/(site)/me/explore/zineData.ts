import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { exploreRevalidateSeconds, exploreTag } from "@/lib/exploreCache";
import { isHttpUrl } from "@/lib/avatar";
import { shippedStatuses } from "./exploreData";
import { authorName, slackNamesFor } from "./slackAuthors";

export type ExploreZine = {
  id: string;
  zineUrl: string;
  title: string;
  author: string;
  href: string | null;
};

function httpOnly(url: string | null): string | null {
  return url && isHttpUrl(url) ? url : null;
}

async function queryExploreZines(limit: number): Promise<ExploreZine[]> {
  const rows = await prisma.project.findMany({
    where: {
      flaggedAt: null,
      deletedAt: null,
      zineUrl: { not: null },
      submissions: { some: { status: { in: [...shippedStatuses] } } },
    },
    orderBy: { updatedAt: "desc" },
    take: limit,
    select: {
      id: true,
      title: true,
      zineUrl: true,
      demoUrl: true,
      githubUrl: true,
      user: { select: { slackId: true } },
    },
  });
  const slackNames = await slackNamesFor(rows.map((row) => row.user.slackId));
  const zines: ExploreZine[] = [];
  for (const row of rows) {
    const zineUrl = httpOnly(row.zineUrl);
    if (!zineUrl) continue;
    zines.push({
      id: row.id,
      zineUrl,
      title: row.title,
      author: authorName(row.user, slackNames),
      href: httpOnly(row.demoUrl) ?? httpOnly(row.githubUrl),
    });
  }
  return zines;
}

const cachedExploreZines = unstable_cache(queryExploreZines, ["explore-zines"], {
  tags: [exploreTag],
  revalidate: exploreRevalidateSeconds,
});

export function listExploreZines(limit = 30): Promise<ExploreZine[]> {
  return cachedExploreZines(limit);
}
