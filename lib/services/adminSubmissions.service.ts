import { prisma } from "@/lib/prisma";
import { auditLog } from "@/lib/audit";
import { sendSubmissionToReview } from "@/lib/review";
import {
  isUnifiedEnabled,
  pushFinalSubmission,
  removeFromUnified,
} from "@/lib/unified";
import { isAdminSettableStatus } from "@/lib/services/admin-attention";
import {
  notifyMakerOfReview,
  notifyMakerOfRevert,
} from "@/lib/services/review-notify.service";
import { takeBackShipLinks } from "@/lib/shipLinks";
import {
  assertHoursNotShared,
  HoursHeldError,
  lockSubmissionUser,
  reverseSubmissionCredits,
} from "@/lib/submission-accounting";
import { ProjectAdminError } from "@/lib/services/adminProjects.service";
import { withAuditExtra, type ServiceActor } from "@/lib/services/serviceActor";
import { Prisma, type Submission } from "@/generated/prisma/client";

export type PushableSubmission = {
  id: string;
  title: string;
  status: string;
  projectId: string | null;
  unifiedAirtableRecordId: string | null;
};

const teamShipSelect = {
  id: true,
  title: true,
  userId: true,
  status: true,
  creditsAwarded: true,
  projectId: true,
  unifiedAirtableRecordId: true,
  teamLeadSubmissionId: true,
} as const;

const missingSubmission = () =>
  new ProjectAdminError("That submission no longer exists.", "notFound");

// a team ships as one review, so an admin decision on one row has to reach
// the rest or the others are stranded behind a lead that already moved
async function teamShipMates(picked: {
  id: string;
  teamLeadSubmissionId?: string | null;
}) {
  const leadId = picked.teamLeadSubmissionId ?? picked.id;
  return prisma.submission.findMany({
    where: {
      id: { not: picked.id },
      OR: [{ id: leadId }, { teamLeadSubmissionId: leadId }],
    },
    orderBy: { userId: "asc" },
    select: teamShipSelect,
  });
}

export async function resendSubmission(input: {
  actor: ServiceActor;
  submissionId: string;
}) {
  const { actor } = input;
  const submission = await prisma.submission.findUnique({
    where: { id: input.submissionId },
    select: { id: true, title: true, status: true, projectId: true },
  });
  if (!submission) throw missingSubmission();

  const sent = await sendSubmissionToReview(submission.id);

  await auditLog({
    entityType: "Submission",
    entityId: submission.id,
    action: "SUBMISSION_ARI_SEND_RETRIED",
    actor: actor.auditActor,
    actorType: actor.actorType,
    beforeValue: { status: submission.status },
    afterValue: withAuditExtra(actor, {
      sent: sent.ok,
      ariId: sent.ok ? sent.ariId : null,
      updated: sent.ok ? (sent.updated ?? false) : null,
      duplicate: sent.ok ? (sent.duplicate ?? false) : null,
      error: sent.ok ? null : sent.error,
    }),
    description: sent.ok
      ? sent.journalReview
        ? `Submission "${submission.title}" is reviewed on Embassy, so nothing was sent to Ari`
        : `Re-sent submission "${submission.title}" to Ari`
      : `Retry of the Ari forward for "${submission.title}" failed: ${sent.error}`,
  });
  return { submission, sent };
}

export async function pushSubmissionToUnified(input: {
  actor: ServiceActor;
  submission: PushableSubmission;
}) {
  const { actor, submission } = input;
  const result = await pushFinalSubmission(submission.id);

  await auditLog({
    entityType: "Submission",
    entityId: submission.id,
    action: "SUBMISSION_UNIFIED_PUSH_RETRIED",
    actor: actor.auditActor,
    actorType: actor.actorType,
    beforeValue: {
      status: submission.status,
      unifiedAirtableRecordId: submission.unifiedAirtableRecordId,
    },
    afterValue: withAuditExtra(actor, {
      pushed: result.ok,
      recordId: result.ok ? result.recordId : null,
      updated: result.ok ? result.updated : null,
      replacedRecordId: result.ok ? (result.replacedRecordId ?? null) : null,
      error: result.ok ? null : result.error,
    }),
    description: result.ok
      ? `Pushed submission "${submission.title}" to Unified (record ${result.recordId}${result.updated ? ", updated existing" : ""}${result.replacedRecordId ? `, replacing missing record ${result.replacedRecordId}` : ""})`
      : `Unified push retry for "${submission.title}" failed: ${result.error}`,
  });
  return result;
}

export async function pushOneSubmissionToUnified(input: {
  actor: ServiceActor;
  submissionId: string;
}) {
  if (!isUnifiedEnabled()) {
    throw new ProjectAdminError(
      "Unified handoff is not configured (FEATURE_UNIFIED / UNIFIED_AIRTABLE_API_KEY / UNIFIED_AIRTABLE_BASE_ID).",
    );
  }
  const submission = await prisma.submission.findUnique({
    where: { id: input.submissionId },
    select: {
      id: true,
      title: true,
      status: true,
      projectId: true,
      unifiedAirtableRecordId: true,
    },
  });
  if (!submission) throw missingSubmission();
  const result = await pushSubmissionToUnified({
    actor: input.actor,
    submission,
  });
  return { submission, result };
}

async function refuseSharedHours(row: Submission): Promise<void> {
  try {
    await assertHoursNotShared(prisma, row);
  } catch (error) {
    if (!(error instanceof HoursHeldError)) throw error;
    throw new ProjectAdminError(error.message);
  }
}

export async function setSubmissionStatus(input: {
  actor: ServiceActor;
  submissionId: string;
  status: "DRAFT" | "SUBMITTED" | "REJECTED" | "ACCEPTED";
  reason: string;
}) {
  const { actor, status, reason } = input;
  const existing = await prisma.submission.findUnique({
    where: { id: input.submissionId },
    select: teamShipSelect,
  });
  if (!existing) throw missingSubmission();
  const mates = (await teamShipMates(existing)).filter(
    (mate) => mate.creditsAwarded === null,
  );
  const rows = [existing, ...mates].filter((row) => row.status !== status);
  if (rows.length === 0) {
    throw new ProjectAdminError(`Already ${status}.`);
  }
  if (existing.creditsAwarded !== null && status !== "ACCEPTED") {
    throw new ProjectAdminError(
      "This submission has already awarded credits. Reversing those is a credits adjustment, not a status change.",
    );
  }
  if (!isAdminSettableStatus(status)) {
    throw new ProjectAdminError(
      "ACCEPTED is not a status you can set. Approval has to come from Ari. " +
        "If Ari has approved it, the webhook will settle it, or run: bun run settle:approved " +
        `${input.submissionId}. If Ari has NOT approved it, set it to SUBMITTED or REJECTED.`,
    );
  }

  if (status === "SUBMITTED") {
    for (const { id } of rows) {
      const row = await prisma.submission.findUnique({ where: { id } });
      if (row) await refuseSharedHours(row);
    }
  }

  const reviewedAt = new Date();
  await prisma.$transaction(
    rows.map((row) =>
      prisma.submission.update({
        where: { id: row.id },
        data: {
          status,
          reviewedAt,
          reviewedById: actor.userId,
          reviewReason: reason,
          ariDecision: null,
          ariSendError: null,
          hoursCheckAt: null,
          hoursHold: Prisma.DbNull,
        },
      }),
    ),
  );

  for (const row of rows) {
    await auditLog({
      entityType: "Submission",
      entityId: row.id,
      action: "SUBMISSION_STATUS_CHANGED",
      actor: actor.auditActor,
      actorType: actor.actorType,
      beforeValue: { status: row.status },
      afterValue: withAuditExtra(actor, {
        status,
        reason,
        ...(row.id === existing.id ? {} : { teamShipOf: existing.id }),
      }),
      description: `Submission "${row.title}": ${row.status} → ${status}: ${reason}`,
    });
  }
  // best-effort DM; a Slack outage must not fail the committed override
  for (const row of rows) await notifyMakerOfReview(row.id);
  return { existing, changed: rows.length };
}

export async function revertSubmission(input: {
  actor: ServiceActor;
  submissionId: string;
  reason: string;
  reverseCredits: boolean;
  removeUnified: boolean;
}) {
  const { actor, reason, reverseCredits, removeUnified } = input;
  const existing = await prisma.submission.findUnique({
    where: { id: input.submissionId },
    select: teamShipSelect,
  });
  if (!existing) throw missingSubmission();
  if (existing.status !== "ACCEPTED") {
    throw new ProjectAdminError(
      `Only an approved submission can be sent back for review. This one is ${existing.status}.`,
    );
  }

  const candidates = [
    existing,
    ...(await teamShipMates(existing)).filter(
      (mate) => mate.status === "ACCEPTED",
    ),
  ];
  const lockOrder = [...new Set(candidates.map((row) => row.userId))].sort();

  let reverted: typeof candidates = [];
  try {
    reverted = await prisma.$transaction(
      async (tx) => {
        for (const userId of lockOrder) await lockSubmissionUser(tx, userId);
        const done: typeof candidates = [];
        for (const candidate of candidates) {
          const submission = await tx.submission.findUnique({
            where: { id: candidate.id },
          });
          const picked = candidate.id === existing.id;
          if (!submission) {
            if (picked) throw new Error("Submission not found.");
            continue;
          }
          if (submission.status !== "ACCEPTED") {
            if (picked) {
              throw new Error(
                `This submission is ${submission.status}, not approved.`,
              );
            }
            continue;
          }
          // admin may already have reversed these credits on the balance
          if (reverseCredits) {
            await reverseSubmissionCredits(tx, submission, {
              id: actor.auditActor,
              actorType: actor.actorType === "API" ? "API" : "ADMIN",
            });
          }
          await takeBackShipLinks(tx, submission);
          await tx.submission.update({
            where: { id: submission.id },
            data: {
              status: "SUBMITTED",
              creditsAwarded: null,
              ariPhase: null,
              ariDecision: null,
              ariSubmissionId: null,
              ariApprovedHours: null,
              ariFraudVerdict: null,
              ariFraudTrustScore: null,
              ariFraudCheckedAt: null,
              ariFraudChecks: Prisma.JsonNull,
              reviewedAt: null,
              reviewedById: null,
              reviewReason: reason,
              ariSendError: null,
              hoursCheckAt: null,
              hoursHold: Prisma.DbNull,
              journalEvidence: Prisma.DbNull,
            },
          });
          done.push(candidate);
        }
        return done;
      },
      { isolationLevel: "ReadCommitted" },
    );
  } catch (error) {
    throw new ProjectAdminError(
      error instanceof Error
        ? error.message
        : "Could not revert the submission. Try again.",
    );
  }

  const sent = await sendSubmissionToReview(existing.id);

  const withRecord = reverted.filter((row) => row.unifiedAirtableRecordId);
  let removedRecords = 0;
  let unifiedError: string | null = null;
  for (const row of reverted) {
    let rowRemoved = false;
    let rowError: string | null = null;
    if (removeUnified && row.unifiedAirtableRecordId) {
      const result = await removeFromUnified(row.id);
      rowRemoved = result.ok && result.removed;
      rowError = result.ok ? null : result.error;
      if (rowRemoved) removedRecords += 1;
      unifiedError ??= rowError;
    }

    await auditLog({
      entityType: "Submission",
      entityId: row.id,
      action: "SUBMISSION_REVERTED_TO_REVIEW",
      actor: actor.auditActor,
      actorType: actor.actorType,
      beforeValue: {
        status: row.status,
        creditsAwarded: row.creditsAwarded,
        unifiedAirtableRecordId: row.unifiedAirtableRecordId,
      },
      afterValue: withAuditExtra(actor, {
        status: "SUBMITTED",
        creditsAwarded: null,
        reason,
        creditsReversed: reverseCredits,
        unifiedRemoved: rowRemoved,
        unifiedRemoveError: rowError,
        reSent: sent.ok,
        ariId: sent.ok ? sent.ariId : null,
        sendError: sent.ok ? null : sent.error,
        ...(row.id === existing.id ? {} : { teamShipOf: existing.id }),
      }),
      description: `Reverted submission "${row.title}" to review${
        reverseCredits
          ? " and reversed its credits"
          : " (credits already handled)"
      }${rowRemoved ? " and removed its Unified record" : ""}`,
    });
  }
  for (const row of reverted) await notifyMakerOfRevert(row.id);

  return {
    existing,
    reverted: reverted.length,
    sent,
    withRecord: withRecord.length,
    removedRecords,
    unifiedError,
  };
}
