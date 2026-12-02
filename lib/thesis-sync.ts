import { ARI_PENDING_PHASES } from "@/lib/ari-phases";
import { retryThesisMirror } from "@/lib/ari";
import { prisma } from "@/lib/prisma";
import { isThesisEnabled, thesisRemovalPhases, withdrawSubmissionFromThesis } from "@/lib/thesis";

type ThesisState = {
  id: string;
  thesisSentAt: Date | null;
  thesisError: string | null;
  thesisRemovedAt: Date | null;
};

export async function syncThesisForPhase(
  submission: ThesisState,
  phase: string,
): Promise<"removed" | "retried" | null> {
  if (!isThesisEnabled() || submission.thesisRemovedAt) return null;
  if (thesisRemovalPhases.has(phase)) {
    await withdrawSubmissionFromThesis(submission.id);
    return "removed";
  }
  // only ships whose earlier thesis send failed; older ships are never backfilled
  if (submission.thesisError && !submission.thesisSentAt && ARI_PENDING_PHASES.has(phase)) {
    return (await retryThesisMirror(submission.id)) ? "retried" : null;
  }
  return null;
}

export async function removeSettledFromThesis(limit: number): Promise<number> {
  if (!isThesisEnabled()) return 0;
  const lingering = await prisma.submission.findMany({
    where: {
      thesisRemovedAt: null,
      AND: [
        { OR: [{ thesisSentAt: { not: null } }, { thesisError: { not: null } }] },
        {
          OR: [
            { status: { in: ["ACCEPTED", "REJECTED"] } },
            { ariPhase: { in: [...thesisRemovalPhases, "withdrawn"] } },
            { project: { flaggedAt: { not: null } } },
            { user: { bannedAt: { not: null } } },
          ],
        },
      ],
    },
    select: { id: true },
    take: limit,
  });
  for (const row of lingering) await withdrawSubmissionFromThesis(row.id);
  return lingering.length;
}
