import type { Prisma, Submission } from "@/generated/prisma/client";
import { isAwaitingReview } from "@/lib/submission-status";

export const stageEventNames: ReadonlySet<string> = new Set([
  "review.claimed",
  "review.released",
  "t1.decided",
  "fraud.sent",
  "fraud.scored",
  "t2.decided",
  "t3.decided",
  "ship.withdrawn",
]);

type Loose = Record<string, unknown>;

function record(value: unknown): Loose | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Loose)
    : null;
}

function text(value: unknown, limit: number): string | null {
  return typeof value === "string" && value.trim()
    ? value.trim().slice(0, limit)
    : null;
}

export async function applyStageEvent(
  tx: Prisma.TransactionClient,
  eventName: string,
  payload: Loose,
  submission: Submission,
): Promise<void> {
  const data: Prisma.SubmissionUpdateInput = { ariLastSyncAt: new Date() };
  const open =
    isAwaitingReview(submission.status) && submission.creditsAwarded === null;
  if (open) {
    const phase = text(payload.ship_phase, 40);
    if (phase && eventName !== "ship.withdrawn") data.ariPhase = phase;

    const fraud = record(payload.fraud);
    const score = fraud?.score;
    const verdict = fraud?.verdict;
    if (
      eventName === "fraud.scored" &&
      (verdict === "passed" || verdict === "failed") &&
      typeof score === "number" &&
      Number.isFinite(score)
    ) {
      data.ariFraudVerdict = verdict;
      data.ariFraudTrustScore = score;
      data.ariFraudChecks = [
        {
          slack_id: null,
          trust_score: score,
          justification: text(fraud?.note, 600),
        },
      ];
      data.ariFraudCheckedAt = new Date();
    }
  }
  await tx.submission.update({ where: { id: submission.id }, data });
}
