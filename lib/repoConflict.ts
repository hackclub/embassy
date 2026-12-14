import { prisma } from "@/lib/prisma";
import { fetchSlackDisplayName } from "@/lib/slack-avatar";
import { repoKey, repoKeysConflict } from "@/lib/repoKey";

type RepoConflictInput = {
  githubUrl: string | null | undefined;
  makerId: string;
  projectId?: string | null;
};

const claimingStatuses = ["SUBMITTED", "FRAUD_REVIEW", "ACCEPTED"] as const;

// like wildcards would over-match, so keep the longest wildcard-free run
export function prefilterToken(repo: string): string {
  const name = repo.split("/").pop() ?? "";
  return name
    .split(/[%_\\]/)
    .reduce((best, part) => (part.length > best.length ? part : best), "");
}

// only a project with a live or accepted submission blocks, and on edit only an older one, so an
// empty project cannot squat a repo. the maker's own projects are updates or reships
export async function findRepoConflictMessage({
  githubUrl,
  makerId,
  projectId,
}: RepoConflictInput): Promise<string | null> {
  const key = repoKey(githubUrl);
  if (!key) return null;
  const token = prefilterToken(key.repo);
  if (token.length < 2) return null;

  const own = projectId
    ? await prisma.project.findUnique({
        where: { id: projectId },
        select: { createdAt: true },
      })
    : null;

  const candidates = await prisma.project.findMany({
    where: {
      deletedAt: null,
      githubUrl: { contains: token, mode: "insensitive" },
      userId: { not: makerId },
      members: { none: { userId: makerId } },
      submissions: { some: { status: { in: [...claimingStatuses] } } },
      ...(projectId ? { id: { not: projectId } } : {}),
      ...(own ? { createdAt: { lt: own.createdAt } } : {}),
    },
    select: { githubUrl: true, user: { select: { slackId: true } } },
    orderBy: { createdAt: "asc" },
    take: 200,
  });

  const clash = candidates.find((candidate) => {
    const other = repoKey(candidate.githubUrl);
    return other !== null && repoKeysConflict(key, other);
  });
  if (!clash) return null;

  const ownerName =
    (await fetchSlackDisplayName(clash.user.slackId)) ?? "another maker";
  return `This repository is already used by ${ownerName}'s project. Ask them for their team invite link and join that project instead of submitting it separately.`;
}
