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

export const exploreSorts = ["newest", "top"] as const;
export type ExploreSort = (typeof exploreSorts)[number];

export function parseExploreSort(value: unknown): ExploreSort {
  return value === "top" ? "top" : "newest";
}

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

function visibleWhere(only: Prisma.ProjectWhereInput): Prisma.ProjectWhereInput {
  return {
    ...only,
    flaggedAt: null,
    deletedAt: null,
    submissions: { some: { status: { in: [...shippedStatuses] } } },
  };
}

const exploreSelect = {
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
} satisfies Prisma.ProjectSelect;

function followingWhere(viewerId: string): Prisma.ProjectWhereInput {
  return {
    user: {
      bannedAt: null,
      makerProfile: { is: { isPublic: true } },
      followers: { some: { followerId: viewerId } },
    },
    profileHiddenBy: { none: {} },
  };
}

function authorSlackNames(rows: ExploreRow[]) {
  return slackNamesFor(rows.map((row) => row.user.slackId));
}

async function queryNewest(
  cursor: string | null,
  pageSize: number,
  viewerId: string | null,
): Promise<OwnedPage> {
  const rows = await prisma.project.findMany({
    where: visibleWhere(viewerId ? followingWhere(viewerId) : {}),
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: pageSize + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: exploreSelect,
  });
  const pageRows = rows.slice(0, pageSize);
  return {
    page: toExplorePage(rows, pageSize, await authorSlackNames(pageRows)),
    ownerIds: pageRows.map((row) => row.userId),
  };
}

export function parseTopCursor(cursor: string): { votes: number; id: string } | null {
  const match = /^(\d{1,9})\.([\w-]{1,64})$/.exec(cursor);
  return match ? { votes: Number(match[1]), id: match[2]! } : null;
}

async function queryTop(
  cursor: string | null,
  pageSize: number,
  viewerId: string | null,
): Promise<OwnedPage> {
  const after = cursor ? parseTopCursor(cursor) : null;
  if (cursor && !after) return { page: { projects: [], nextCursor: null }, ownerIds: [] };
  const statuses = [...shippedStatuses];
  const ranked = await prisma.$queryRaw<{ id: string; votes: number }[]>`
    SELECT p."id", COUNT(v."id")::int AS "votes"
    FROM "Project" p
    JOIN "Submission" s ON s."projectId" = p."id" AND s."status"::text = ANY(${statuses})
    LEFT JOIN "Vote" v ON v."submissionId" = s."id"
    WHERE p."flaggedAt" IS NULL AND p."deletedAt" IS NULL
      AND (${viewerId}::text IS NULL OR (
        EXISTS (SELECT 1 FROM "MakerFollow" f
          WHERE f."followedId" = p."userId" AND f."followerId" = ${viewerId})
        AND EXISTS (SELECT 1 FROM "User" u
          JOIN "MakerProfile" m ON m."userId" = u."id"
          WHERE u."id" = p."userId" AND u."bannedAt" IS NULL AND m."isPublic")
        AND NOT EXISTS (SELECT 1 FROM "ProfileHiddenProject" h WHERE h."projectId" = p."id")
      ))
    GROUP BY p."id"
    HAVING ${after?.id ?? null}::text IS NULL
      OR (COUNT(v."id"), p."id") < (${after?.votes ?? 0}::int, ${after?.id ?? null}::text)
    ORDER BY "votes" DESC, p."id" DESC
    LIMIT ${pageSize + 1}
  `;
  const pageRanked = ranked.slice(0, pageSize);
  const found = await prisma.project.findMany({
    where: visibleWhere({
      ...(viewerId ? followingWhere(viewerId) : {}),
      id: { in: pageRanked.map((entry) => entry.id) },
    }),
    select: exploreSelect,
  });
  const byId = new Map(found.map((row) => [row.id, row]));
  const rows = pageRanked.flatMap((entry) => byId.get(entry.id) ?? []);
  const slackNames = await authorSlackNames(rows);
  const last = pageRanked.at(-1);
  return {
    page: {
      projects: rows.map((row) => toExploreProject(row, slackNames)),
      nextCursor: ranked.length > pageSize && last ? `${last.votes}.${last.id}` : null,
    },
    ownerIds: rows.map((row) => row.userId),
  };
}

function queryExploreProjects(
  cursor: string | null,
  pageSize: number,
  sort: ExploreSort,
  viewerId: string | null = null,
): Promise<OwnedPage> {
  const query = sort === "top" ? queryTop : queryNewest;
  return query(cursor, pageSize, viewerId);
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

const cachedExploreProjects = unstable_cache(
  (cursor: string | null, pageSize: number, sort: ExploreSort) =>
    queryExploreProjects(cursor, pageSize, sort),
  ["explore-projects-sorted"],
  { tags: [exploreTag], revalidate: exploreRevalidateSeconds },
);

export function listExploreProjects(
  cursor: string | null = null,
  pageSize = explorePageSize,
  sort: ExploreSort = "newest",
): Promise<ExplorePage> {
  return cachedExploreProjects(cursor, pageSize, sort).then(linkAuthors);
}

// never cached: a page turned private or a ban has to apply on the next load
export function listFollowingProjects(
  viewerId: string,
  cursor: string | null = null,
  pageSize = explorePageSize,
  sort: ExploreSort = "newest",
): Promise<ExplorePage> {
  return queryExploreProjects(cursor, pageSize, sort, viewerId).then(linkAuthors);
}
