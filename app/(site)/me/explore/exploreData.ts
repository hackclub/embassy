import { prisma } from "@/lib/prisma";
import { isHttpUrl } from "@/lib/avatar";
import { normalizeProjectTrack, type ProjectTrack } from "@/lib/project-track";

export type ExploreProject = {
  id: string;
  title: string;
  description: string | null;
  thumbnailUrl: string | null;
  demoUrl: string | null;
  githubUrl: string | null;
  track: ProjectTrack;
  author: string;
  hours: number | null;
  votes: number;
};

type ExploreRow = {
  id: string;
  title: string;
  description: string | null;
  thumbnailUrl: string | null;
  demoUrl: string | null;
  githubUrl: string | null;
  track: string;
  user: { name: string | null; displayName: string | null };
  submissions: { hackatimeHours: number | null; _count: { votes: number } }[];
};

function httpOnly(url: string | null): string | null {
  return url && isHttpUrl(url) ? url : null;
}

export const shippedStatuses = ["SUBMITTED", "ACCEPTED"] as const;

export function toExploreProject(row: ExploreRow): ExploreProject {
  const hours = row.submissions[0]?.hackatimeHours ?? null;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    thumbnailUrl: httpOnly(row.thumbnailUrl),
    demoUrl: httpOnly(row.demoUrl),
    githubUrl: httpOnly(row.githubUrl),
    track: normalizeProjectTrack(row.track),
    author: row.user.displayName ?? row.user.name ?? "a maker",
    hours: hours == null ? null : Math.round(hours * 10) / 10,
    votes: row.submissions.reduce(
      (sum, submission) => sum + submission._count.votes,
      0,
    ),
  };
}

export const explorePageSize = 24;

export type ExplorePage = {
  projects: ExploreProject[];
  nextCursor: string | null;
};

// rows are fetched with one extra so we know whether another page exists
export function toExplorePage(
  rows: ExploreRow[],
  pageSize: number,
): ExplorePage {
  const hasMore = rows.length > pageSize;
  const pageRows = hasMore ? rows.slice(0, pageSize) : rows;
  return {
    projects: pageRows.map(toExploreProject),
    nextCursor: hasMore ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

export async function listExploreProjects(
  cursor: string | null = null,
  pageSize = explorePageSize,
): Promise<ExplorePage> {
  const rows = await prisma.project.findMany({
    where: {
      flaggedAt: null,
      submissions: { some: { status: { in: [...shippedStatuses] } } },
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: pageSize + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: {
      id: true,
      title: true,
      description: true,
      thumbnailUrl: true,
      demoUrl: true,
      githubUrl: true,
      track: true,
      user: { select: { name: true, displayName: true } },
      submissions: {
        where: { status: { in: [...shippedStatuses] } },
        orderBy: { createdAt: "desc" },
        select: { hackatimeHours: true, _count: { select: { votes: true } } },
      },
    },
  });
  return toExplorePage(rows, pageSize);
}
