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

// a project holds a repo once it has a live or accepted submission, whatever its age: first to
// submit wins and an empty project cannot squat. the maker's own projects are updates or reships
export async function findRepoConflictMessage({
  githubUrl,
  makerId,
  projectId,
}: RepoConflictInput): Promise<string | null> {
  const key = repoKey(githubUrl);
  if (!key) return null;
  const token = prefilterToken(key.repo);
  if (token.length < 2) return null;

  const candidates = await prisma.project.findMany({
    where: {
      deletedAt: null,
      // a percent-encoded url never contains the plain name, so those always go to the full check
      OR: [
        { githubUrl: { contains: token, mode: "insensitive" } },
        { githubUrl: { contains: "%" } },
      ],
      userId: { not: makerId },
      members: { none: { userId: makerId } },
      submissions: { some: { status: { in: [...claimingStatuses] } } },
      ...(projectId ? { id: { not: projectId } } : {}),
    },
    select: { githubUrl: true, user: { select: { slackId: true } } },
    orderBy: { createdAt: "asc" },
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
