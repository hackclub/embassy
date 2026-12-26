import type { Prisma } from "../../../../generated/prisma/client";
import { getCurrentUserWithRole } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { RATE_LIMITS, rateLimitIdentifier } from "@/lib/rate-limit";
import {
  explorePageSize,
  listExploreProjects,
  listFollowingProjects,
  shippedStatuses,
  type ExplorePage,
  type ExploreProject,
  type ExploreSort,
} from "./exploreData";

export type ViewerProject = ExploreProject & {
  voted: boolean;
  canVote: boolean;
};
export type ViewerPage = { projects: ViewerProject[]; nextCursor: string | null };
export type VoteResult =
  | { ok: true; voted: boolean; votes: number }
  | { ok: false; message: string };

const notVotable = "you can't vote on this project";

function votableWhere(userId: string): Prisma.ProjectWhereInput {
  const shipped = { status: { in: [...shippedStatuses] } };
  return {
    flaggedAt: null,
    deletedAt: null,
    userId: { not: userId },
    members: { none: { userId } },
    AND: [{ submissions: { some: shipped } }, { submissions: { none: { userId } } }],
  };
}

async function withViewerVotes(page: ExplorePage, userId: string): Promise<ViewerPage> {
  const ids = page.projects.map((project) => project.id);
  if (ids.length === 0) return { projects: [], nextCursor: page.nextCursor };
  const [votable, submissions] = await Promise.all([
    prisma.project.findMany({
      where: { ...votableWhere(userId), id: { in: ids } },
      select: { id: true },
    }),
    prisma.submission.findMany({
      where: { projectId: { in: ids }, status: { in: [...shippedStatuses] } },
      select: {
        projectId: true,
        votes: { where: { userId }, select: { id: true } },
        _count: { select: { votes: true } },
      },
    }),
  ]);
  const canVote = new Set(votable.map((project) => project.id));
  const voted = new Set<string>();
  const counts = new Map<string, number>();
  for (const submission of submissions) {
    const projectId = submission.projectId!;
    counts.set(projectId, (counts.get(projectId) ?? 0) + submission._count.votes);
    if (submission.votes.length > 0) voted.add(projectId);
  }
  return {
    projects: page.projects.map((project) => ({
      ...project,
      votes: counts.get(project.id) ?? 0,
      voted: voted.has(project.id),
      canVote: canVote.has(project.id),
    })),
    nextCursor: page.nextCursor,
  };
}

export async function loadViewerPage(
  viewerId: string,
  { following, sort, cursor }: { following: boolean; sort: ExploreSort; cursor: string | null },
): Promise<ViewerPage> {
  const page = following
    ? await listFollowingProjects(viewerId, cursor, explorePageSize, sort)
    : await listExploreProjects(cursor, explorePageSize, sort);
  return withViewerVotes(page, viewerId);
}

async function addVote(projectId: string, userId: string) {
  const shipped = { in: [...shippedStatuses] };
  const existing = await prisma.vote.findFirst({
    where: { userId, submission: { projectId, status: shipped } },
    select: { id: true },
  });
  if (existing) return;
  const submissions = await prisma.submission.findMany({
    where: { projectId, status: shipped },
    orderBy: { createdAt: "asc" },
    select: { id: true, status: true },
  });
  const target =
    submissions.find((submission) => submission.status === "ACCEPTED") ?? submissions.at(-1);
  if (!target) return;
  try {
    // a vote left on a returned ship moves to the current one
    await prisma.vote.upsert({
      where: { projectId_userId: { projectId, userId } },
      create: { projectId, userId, submissionId: target.id },
      update: { submissionId: target.id },
    });
  } catch (error) {
    if ((error as { code?: string }).code !== "P2002") throw error;
  }
}

export async function castProjectVote(projectId: unknown, voted: unknown): Promise<VoteResult> {
  if (
    typeof projectId !== "string" ||
    !/^[\w-]{1,64}$/.test(projectId) ||
    typeof voted !== "boolean"
  ) {
    return { ok: false, message: notVotable };
  }
  const user = await getCurrentUserWithRole();
  if (!user) return { ok: false, message: "you need to sign in again" };
  const quota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.projectVote);
  if (!quota.allowed) return { ok: false, message: "slow down, try again in a few minutes" };

  const project = await prisma.project.findFirst({
    where: { ...votableWhere(user.id), id: projectId },
    select: { id: true },
  });
  if (!project) return { ok: false, message: notVotable };

  if (voted) {
    await addVote(projectId, user.id);
  } else {
    await prisma.vote.deleteMany({
      where: { userId: user.id, OR: [{ projectId }, { submission: { projectId } }] },
    });
  }
  const votes = await prisma.vote.count({
    where: { submission: { projectId, status: { in: [...shippedStatuses] } } },
  });
  return { ok: true, voted, votes };
}
