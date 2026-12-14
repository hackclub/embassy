import { prisma } from "@/lib/prisma";
import { fetchSlackDisplayName } from "@/lib/slack-avatar";
import { repoKey, repoKeysConflict } from "@/lib/repoKey";

type RepoConflictInput = {
  githubUrl: string | null | undefined;
  makerId: string;
  projectId?: string | null;
};

// the maker's own other projects are skipped: existing logic treats those as updates or reships
export async function findRepoConflictMessage({
  githubUrl,
  makerId,
  projectId,
}: RepoConflictInput): Promise<string | null> {
  const key = repoKey(githubUrl);
  if (!key) return null;
  const pathPart = key.repo.split("/").slice(1).join("/");
  if (!pathPart) return null;

  const candidates = await prisma.project.findMany({
    where: {
      deletedAt: null,
      githubUrl: { contains: pathPart, mode: "insensitive" },
      userId: { not: makerId },
      members: { none: { userId: makerId } },
      ...(projectId ? { id: { not: projectId } } : {}),
    },
    select: { githubUrl: true, user: { select: { slackId: true } } },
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
