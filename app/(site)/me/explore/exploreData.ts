import { unstable_cache } from "next/cache";
import type { Prisma } from "../../../../generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { exploreRevalidateSeconds, exploreTag } from "@/lib/exploreCache";
import { isHttpUrl } from "@/lib/avatar";
import { normalizeProjectTrack, type ProjectTrack } from "@/lib/project-track";
import { publicHandles } from "@/lib/profile/publicHandles";
import { authorName, slackNamesFor } from "./slackAuthors";

export type ExploreProject = {
  id: string;
  title: string;
  description: string | null;
  thumbnailUrl: string | null;
  demoUrl: string | null;
  githubUrl: string | null;
  track: ProjectTrack;
  author: string;
  authorHandle: string | null;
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
  userId?: string;
  user: { slackId: string | null };
  submissions: { hackatimeHours: number | null; _count: { votes: number } }[];
};

function httpOnly(url: string | null): string | null {
  return url && isHttpUrl(url) ? url : null;
}

export const shippedStatuses = ["SUBMITTED", "ACCEPTED"] as const;

export function toExploreProject(
  row: ExploreRow,
  slackNames: Map<string, string> = new Map(),
): ExploreProject {
  const hours = row.submissions[0]?.hackatimeHours ?? null;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    thumbnailUrl: httpOnly(row.thumbnailUrl),
    demoUrl: httpOnly(row.demoUrl),
    githubUrl: httpOnly(row.githubUrl),
    track: normalizeProjectTrack(row.track),
    author: authorName(row.user, slackNames),
    authorHandle: null,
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
  slackNames: Map<string, string> = new Map(),
): ExplorePage {
  const hasMore = rows.length > pageSize;
  const pageRows = hasMore ? rows.slice(0, pageSize) : rows;
  return {
    projects: pageRows.map((row) => toExploreProject(row, slackNames)),
    nextCursor: hasMore ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

// owner ids sit beside the projects, never on them, and stay on the server
type OwnedPage = { page: ExplorePage; ownerIds: string[] };

async function queryExploreProjects(
  cursor: string | null,
  pageSize: number,
  only: Prisma.ProjectWhereInput = {},
): Promise<OwnedPage> {
  const rows = await prisma.project.findMany({
    where: {
      ...only,
      flaggedAt: null,
      deletedAt: null,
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
      userId: true,
      user: { select: { slackId: true } },
      submissions: {
        where: { status: { in: [...shippedStatuses] } },
        orderBy: { createdAt: "desc" },
        select: { hackatimeHours: true, _count: { select: { votes: true } } },
      },
    },
  });
  const slackNames = await slackNamesFor(
    rows.slice(0, pageSize).map((row) => row.user.slackId),
  );
  return {
    page: toExplorePage(rows, pageSize, slackNames),
    ownerIds: rows.slice(0, pageSize).map((row) => row.userId),
  };
}

// asked on every request: a page turned private or a hidden project must lose its link at once
async function linkAuthors({ page, ownerIds }: OwnedPage): Promise<ExplorePage> {
  if (page.projects.length === 0) return page;
  const [handles, hidden] = await Promise.all([
    publicHandles([...new Set(ownerIds)]),
    prisma.profileHiddenProject.findMany({
      where: { projectId: { in: page.projects.map((project) => project.id) } },
      select: { userId: true, projectId: true },
    }),
  ]);
  return {
    ...page,
    projects: page.projects.map((project, at) => {
      const ownerId = ownerIds[at]!;
      const isHidden = hidden.some(
        (row) => row.projectId === project.id && row.userId === ownerId,
      );
      return { ...project, authorHandle: isHidden ? null : (handles.get(ownerId) ?? null) };
    }),
  };
}

const cachedExploreProjects = unstable_cache(queryExploreProjects, ["explore-projects-owned"], {
  tags: [exploreTag],
  revalidate: exploreRevalidateSeconds,
});

export function listExploreProjects(
  cursor: string | null = null,
  pageSize = explorePageSize,
): Promise<ExplorePage> {
  return cachedExploreProjects(cursor, pageSize).then(linkAuthors);
}

// never cached: a page turned private or a ban has to apply on the next load
export function listFollowingProjects(
  viewerId: string,
  cursor: string | null = null,
  pageSize = explorePageSize,
): Promise<ExplorePage> {
  return queryExploreProjects(cursor, pageSize, {
    user: {
      bannedAt: null,
      makerProfile: { is: { isPublic: true } },
      followers: { some: { followerId: viewerId } },
    },
    profileHiddenBy: { none: {} },
  }).then(linkAuthors);
}
