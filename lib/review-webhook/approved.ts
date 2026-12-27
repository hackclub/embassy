import type { AriKnownWebhookEvent } from "@hackclub/ari";
import type { Prisma, Submission } from "@/generated/prisma/client";
import { journalProgramMinutes } from "@/lib/ari-journals";
import {
  approvedHoursFrom,
  deflatedClaimedHours,
  reviewerJustification,
  type AriReviewWithSeconds,
} from "@/lib/ari-review-fields";
import { MAX_REVIEWABLE_HOURS } from "@/lib/constants";
import { journalEvidenceUpdate } from "@/lib/journalEvidence";
import { creditsForHours } from "@/lib/helpers";
import { capToReshipHours } from "@/lib/reship";
import { awardHourLimit, recordHoursHold } from "@/lib/reshipCap";
import { addCredits } from "@/lib/services/credits.service";
import { publishShipLinks } from "@/lib/shipLinks";
import { isAwaitingReview } from "@/lib/submission-status";
import { reviewMarksValidZine } from "@/lib/validZine";
import { unmarkedZineNote, zineBonusFor, zineLeftUnmarked } from "@/lib/zineBonus";
import {
  SubmissionAccountingError,
  SubmissionHeldError,
} from "@/lib/submission-accounting";
import {
  approvedWithoutNote,
  notApplied,
  reviewFor,
  round,
  type AuditPayload,
  type EventContext,
} from "./shared";
import { aiProjectLabel, approvedReview, eventSequence } from "./v2";

export async function applyApproved(
  tx: Prisma.TransactionClient,
  event: Extract<AriKnownWebhookEvent, { event: "review.approved" }>,
  submission: Submission,
  context: EventContext,
): Promise<AuditPayload | null> {
  const { delivered, sync, teammate, label, log } = context;
  const review = reviewFor(
    approvedReview(event),
    event.collaborators,
    teammate,
  );
  const captured = {
    ...reviewerJustification(review),
    ...journalEvidenceUpdate(event, teammate !== null),
  };
  const read = {
    ...delivered,
    status: submission.status,
    creditsAwarded: submission.creditsAwarded,
    ariSubmissionId: submission.ariSubmissionId,
  };
  const settled = submission.creditsAwarded !== null || submission.status === "ACCEPTED";
  const aiProject = aiProjectLabel(event);
  if (
    aiProject !== null &&
    aiProject !== submission.aiProject &&
    (settled || isAwaitingReview(submission.status))
  ) {
    await tx.submission.update({
      where: { id: submission.id },
      data: { aiProject },
    });
  }
  if (settled) {
    const approvedHours = approvedHoursFrom(review as AriReviewWithSeconds, {
      payableProgramHours: journalProgramMinutes(submission) / 60,
    });
    log.warn(
      {
        ...delivered,
        submissionId: submission.id,
        status: submission.status,
        creditsAwarded: submission.creditsAwarded,
        approvedHours: approvedHours ?? null,
      },
      "ari approved a submission that was already settled; nothing was awarded",
    );
    await tx.submission.update({
      where: { id: submission.id },
      data: {
        ariLastSyncAt: new Date(),
        ...captured,
      },
    });
    return {
      id: submission.id,
      action: "SUBMISSION_APPROVAL_ALREADY_SETTLED",
      description:
        `${label} sent a NEW approval for submission "${submission.title}" after it ` +
        `was already settled` +
        `${approvedHours == null ? "" : ` (${round(approvedHours)} approved)`}` +
        `. Nothing was awarded and nothing was reversed, which is correct: an ` +
        `award cannot be paid twice. The extra decision is ${label}'s to resolve, so ` +
        `check the review in ${label} before changing anything on our side.`,
      afterValue: {
        ...delivered,
        status: submission.status,
        creditsAwarded: submission.creditsAwarded,
        approvedHours: approvedHours ?? null,
        technicalFeaturesCaptured: Boolean(
          review.justification?.technical_features?.trim(),
        ),
      },
    };
  }
  if (!isAwaitingReview(submission.status)) {
    notApplied(
      true,
      "error",
      "the submission is no longer awaiting review",
      {
        ...delivered,
        submissionId: submission.id,
        status: submission.status,
        creditsAwarded: submission.creditsAwarded,
      },
      {
        id: submission.id,
        action: "SUBMISSION_APPROVAL_NOT_PENDING",
        description:
          `${label} approved submission "${submission.title}", which is ` +
          `${submission.status} here and holds no credits, so the approval could not ` +
          `be applied. Nothing was awarded and nothing was reversed. ${label} is asked ` +
          `to retry, and the approval lands if the row is awaiting review again.`,
        afterValue: read,
      },
    );
  }

  const payableProgramHours = journalProgramMinutes(submission) / 60;
  const reviewedHours = deflatedClaimedHours(
    review as AriReviewWithSeconds,
    submission.hackatimeHours,
    { payableProgramHours },
  );
  const ariReportedHours = approvedHoursFrom(review as AriReviewWithSeconds, {
    payableProgramHours,
  });
  let quarantineReason: string | null = null;
  let hourLimit: number | null = null;
  try {
    hourLimit = await awardHourLimit(tx, submission, {
      approvedHours: reviewedHours,
      reportedHours: ariReportedHours,
    });
  } catch (error) {
    if (error instanceof SubmissionHeldError) {
      await recordHoursHold(
        tx,
        submission.id,
        error,
        "platform",
        reviewMarksValidZine(event.review.fields),
        captured,
      );
      return holdApproval(tx, submission, event, context, error.message);
    }
    if (!(error instanceof SubmissionAccountingError)) throw error;
    quarantineReason = `${label} approved this, but no credits were awarded: ${error.message}`;
  }
  if (quarantineReason) {
    log.error(
      { ...delivered, submissionId: submission.id, quarantineReason },
      "ari approval refused by our own accounting; the submission is quarantined",
    );
    await tx.submission.update({
      where: { id: submission.id },
      data: {
        ariLastSyncAt: new Date(),
        ...captured,
        status: "REJECTED",
        reviewedById: null,
        reviewedAt: new Date(),
        reviewReason: quarantineReason,
      },
    });
    return {
      id: submission.id,
      action: "SUBMISSION_APPROVAL_QUARANTINED",
      description:
        `${label} approved submission "${submission.title}", which is the branch that ` +
        `pays, and our own accounting refused to let it: ${quarantineReason} ` +
        `The submission is held at REJECTED with that reason instead of being ` +
        `approved, so an admin can verify the original Hackatime source and ` +
        `settle it deliberately.`,
      afterValue: { ...read, quarantineReason },
    };
  }

  const recordedHours = submission.hackatimeHours ?? 0;
  const approvedHours = capToReshipHours(reviewedHours, hourLimit);

  if (approvedHours == null && (submission.ariSubmissionId || teammate)) {
    log.warn(
      {
        ...delivered,
        submissionId: submission.id,
        ariSubmissionId: submission.ariSubmissionId,
      },
      "ari approval carried no hours figure for a submission already through ari",
    );
    await tx.submission.update({
      where: { id: submission.id },
      data: {
        ariLastSyncAt: new Date(),
        ...captured,
      },
    });
    return {
      id: submission.id,
      action: "SUBMISSION_APPROVAL_WITHOUT_HOURS",
      description:
        `${label} approved submission "${submission.title}" but sent no hours figure ` +
        `(neither approved_hours nor approved_minutes, or the figure is not a ` +
        `plausible number of hours), and this submission has ` +
        `been through ${label}, so its Hackatime total is cumulative rather than ` +
        `per-ship and cannot stand in. Nothing was credited and the ` +
        `submission is still awaiting review. This is a data problem on the ${label} side, not ` +
        `a problem with the maker's project: escalate it to ${label} ` +
        `rather than editing anything on our side.`,
      afterValue: { ...read, recordedHours, approvedHours: null },
    };
  }

  const creditedHours = approvedHours ?? recordedHours;
  const overCreditCeiling =
    Number.isFinite(creditedHours) && creditedHours > MAX_REVIEWABLE_HOURS;
  const zineBonus = await zineBonusFor(
    tx,
    reviewMarksValidZine(event.review.fields),
    submission.projectId,
  );
  const credits = creditsForHours(creditedHours, { hasZine: zineBonus });
  if (overCreditCeiling) {
    log.warn(
      {
        ...delivered,
        submissionId: submission.id,
        creditedHours,
        ceiling: MAX_REVIEWABLE_HOURS,
      },
      "ari approval carried more hours than the single-award credit ceiling; nothing was awarded",
    );
  }

  const note = review.note_to_maker || approvedWithoutNote;
  const ceilingSuffix = overCreditCeiling
    ? ` ${round(creditedHours)}h was above our ${MAX_REVIEWABLE_HOURS}h ceiling for a single ` +
      `award, so no stamps were paid automatically. An admin will sort this out with you.`
    : "";
  const deflated =
    approvedHours != null &&
    !submission.hackatimeWaived &&
    Math.abs(approvedHours - recordedHours) >= 0.05;
  const unexplainedDeflation =
    deflated && !(review.justification?.deflation_reason ?? "").trim();
  const reviewReason = deflated
    ? `${note.slice(0, 1800)}\n\nHours: ${round(approvedHours)} counted (${round(recordedHours)} tracked).${
        unexplainedDeflation
          ? " The reviewer didn't say why, so if that looks wrong, ask us and we'll query it."
          : ""
      }${ceilingSuffix}`
    : `${note.slice(0, 2000)}${ceilingSuffix}`;

  await tx.submission.update({
    where: { id: submission.id },
    data: {
      ...sync,
      ...captured,
      status: "ACCEPTED",
      creditsAwarded: credits,
      zineBonus: zineBonus && credits > 0,
      reviewedById: null,
      reviewedAt: new Date(),
      reviewReason,
      ariApprovedHours: approvedHours ?? null,
      ariReportedHours: ariReportedHours ?? null,
      ariPhase: "reviewed",
      ariDecision: "approved",
    },
  });
  await publishShipLinks(tx, submission);
  const zineUnmarked =
    credits > 0 &&
    (await zineLeftUnmarked(tx, reviewMarksValidZine(event.review.fields), submission.projectId));
  if (zineUnmarked) {
    log.warn(
      { ...delivered, submissionId: submission.id },
      "project has a zine the review did not mark as valid; paid the base rate",
    );
  }
  if (credits > 0)
    await addCredits(
      {
        userId: submission.userId,
        amount: credits,
        type: "EARNED",
        submissionId: submission.id,
        description: `Credits for accepted submission: ${submission.title}`,
      },
      tx,
    );
  return {
    id: submission.id,
    action: "SUBMISSION_ACCEPTED",
    description: overCreditCeiling
      ? `${label} approved submission "${submission.title}" with ${round(creditedHours)}h, above the ${MAX_REVIEWABLE_HOURS}h credit ceiling. Marked ACCEPTED and awarded NOTHING, so this needs a human to award it deliberately.`
      : deflated
        ? `${label} approved submission "${submission.title}" with ${round(approvedHours)}h of ${round(recordedHours)}h tracked${unexplainedDeflation ? " and no stated reason" : ""}${zineUnmarked ? `. ${unmarkedZineNote}` : ""}`
        : `${label} approved submission "${submission.title}"${
            zineUnmarked ? `. ${unmarkedZineNote}` : ""
          }`,
    afterValue: {
      ...delivered,
      creditsAwarded: credits,
      zineBonus: zineBonus && credits > 0,
      technicalFeaturesCaptured: Boolean(
        review.justification?.technical_features?.trim(),
      ),
      ...(overCreditCeiling
        ? {
            overCreditCeiling: true,
            creditedHours,
            ceiling: MAX_REVIEWABLE_HOURS,
          }
        : {}),
      ...(deflated
        ? {
            recordedHours,
            approvedHours,
            deflationReason: review.justification?.deflation_reason ?? null,
            unexplainedDeflation,
          }
        : {}),
    },
  };
}

async function holdApproval(
  tx: Prisma.TransactionClient,
  submission: Submission,
  event: Extract<AriKnownWebhookEvent, { event: "review.approved" }>,
  context: EventContext,
  reason: string,
): Promise<AuditPayload | null> {
  const { delivered, label, log } = context;
  const earlier = await tx.auditLog.findFirst({
    where: {
      entityType: "Submission",
      entityId: submission.id,
      action: "SUBMISSION_APPROVAL_HELD",
      afterValue: { path: ["shipId"], equals: event.id },
    },
    select: { id: true },
  });
  log.warn(
    { ...delivered, submissionId: submission.id, reason, alreadyHeld: Boolean(earlier) },
    "ari approval held: nothing was awarded and the submission keeps its status",
  );
  if (earlier) return null;
  return {
    id: submission.id,
    action: "SUBMISSION_APPROVAL_HELD",
    description:
      `${label} approved submission "${submission.title}", but it is held: ${reason} ` +
      `Nothing was credited or pushed and the submission is still awaiting review, ` +
      `so a later decision can apply once the hold is lifted.`,
    afterValue: {
      ...delivered,
      shipId: event.id,
      sequence: eventSequence(event),
      reason,
      status: submission.status,
    },
  };
}
