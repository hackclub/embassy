import { auditLog } from "@/lib/audit";
import { getBaseUrl } from "@/lib/base-url";
import { fraudReviewMessage } from "@/lib/fraud-review";
import { prisma } from "@/lib/prisma";
import { lockSubmissionUser } from "@/lib/submission-accounting";

function isMarkableSubmission(status: string, creditsAwarded: unknown): boolean {
  return status === "SUBMITTED" && creditsAwarded == null;
}

export function shouldMarkFraudReview(
  phase: string | null,
  status: string,
  creditsAwarded: unknown,
): boolean {
  return phase === "fraud_review" && isMarkableSubmission(status, creditsAwarded);
}

export async function markFraudReviewFromAri(
  submissionId: string,
  baseUrl = getBaseUrl(),
): Promise<string[]> {
  const existing = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: {
      id: true,
      userId: true,
      status: true,
      creditsAwarded: true,
      title: true,
      teamLeadSubmissionId: true,
      project: { select: { title: true } },
    },
  });
  if (!existing || !isMarkableSubmission(existing.status, existing.creditsAwarded)) {
    return [];
  }

  const title = existing.project?.title ?? existing.title;
  const data = {
    status: "FRAUD_REVIEW" as const,
    reviewedById: null,
    reviewedAt: new Date(),
    reviewReason: fraudReviewMessage(title, `${baseUrl}/me/shop`),
    ariPhase: "fraud_review",
    ariLastSyncAt: new Date(),
  };

  const updatedIds = await prisma.$transaction(async (transaction) => {
    const fresh = await transaction.submission.findUnique({
      where: { id: submissionId },
      select: { userId: true, status: true, creditsAwarded: true },
    });
    if (!fresh || !isMarkableSubmission(fresh.status, fresh.creditsAwarded)) {
      return null;
    }
    await lockSubmissionUser(transaction, fresh.userId);
    const locked = await transaction.submission.findUnique({
      where: { id: submissionId },
      select: { status: true, creditsAwarded: true },
    });
    if (!locked || !isMarkableSubmission(locked.status, locked.creditsAwarded)) {
      return null;
    }

    const leadId = existing.teamLeadSubmissionId ?? existing.id;
    const mates = await transaction.submission.findMany({
      where: {
        id: { not: submissionId },
        OR: [{ id: leadId }, { teamLeadSubmissionId: leadId }],
        status: "SUBMITTED",
        creditsAwarded: null,
      },
      select: { id: true, status: true, title: true, project: { select: { title: true } } },
      orderBy: { userId: "asc" },
    });

    await transaction.submission.update({ where: { id: submissionId }, data });
    for (const mate of mates) {
      await transaction.submission.update({ where: { id: mate.id }, data });
    }

    const rows = [
      { id: submissionId, beforeStatus: locked.status, title, teamShipOf: null },
      ...mates.map((mate) => ({
        id: mate.id,
        beforeStatus: mate.status,
        title: mate.project?.title ?? mate.title,
        teamShipOf: existing.id,
      })),
    ];
    for (const row of rows) {
      await auditLog(
        {
          entityType: "Submission",
          entityId: row.id,
          action: "SUBMISSION_FRAUD_REVIEW",
          actor: "ari",
          actorType: "SYSTEM",
          beforeValue: { status: row.beforeStatus },
          afterValue: {
            status: "FRAUD_REVIEW",
            ariPhase: "fraud_review",
            ...(row.teamShipOf ? { teamShipOf: row.teamShipOf } : {}),
          },
          description: `Ari moved submission "${row.title}" to fraud review: ${row.beforeStatus} → FRAUD_REVIEW`,
        },
        transaction,
      );
    }
    return rows.map((row) => row.id);
  });

  return updatedIds ?? [];
}
