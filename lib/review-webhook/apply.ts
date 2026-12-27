import type { AriKnownWebhookEvent } from "@hackclub/ari";
import { Prisma, type Submission } from "@/generated/prisma/client";
import { hoursCheckForMaker } from "@/lib/hoursHold";
import { takeBackShipLinks } from "@/lib/shipLinks";
import type { TeammateIdentity } from "@/lib/ari-team";
import { fraudRecord, reviewerJustification } from "@/lib/ari-review-fields";
import { isAwaitingReview } from "@/lib/submission-status";
import {
  assertSubmissionCanBeAwarded,
  reverseSubmissionCredits,
  SubmissionAccountingError,
  HoursHeldError,
  SubmissionHeldError,
} from "@/lib/submission-accounting";
import { applyApproved } from "./approved";
import {
  markProjectPermanentlyRejected,
  permanentRejectionFallback,
} from "@/lib/permanent-rejection";
import { permanentRejection } from "./v2";
import {
  changesWithoutNote,
  notApplied,
  rejectedWithoutNote,
  resetPhase,
  revertedReason,
  reviewFor,
  type AuditPayload,
  type EventContext,
  type ReviewSource,
} from "./shared";

export async function applyEvent(
  tx: Prisma.TransactionClient,
  event: AriKnownWebhookEvent,
  submission: Submission,
  deliveryId: string,
  teammate: TeammateIdentity | null,
  source: ReviewSource,
): Promise<AuditPayload | null> {
  const { label, log } = source;
  const sync = teammate
    ? { ariLastSyncAt: new Date() }
    : {
        ariSubmissionId: event.id,
        reviewPlatform: source.platform,
        ariLastSyncAt: new Date(),
      };
  const delivered = {
    event: event.event,
    ariId: event.id,
    deliveryId,
    externalId: event.external_id,
    ...(teammate ? { teammateSubmissionId: submission.id } : {}),
  };
  const context: EventContext = {
    source,
    label,
    log,
    delivered,
    sync,
    teammate,
  };
  switch (event.event) {
    case "review.approved":
      return applyApproved(tx, event, submission, context);
    case "review.changes":
    case "review.rejected": {
      const review = reviewFor(event.review, event.collaborators, teammate);
      if (
        !isAwaitingReview(submission.status) ||
        submission.creditsAwarded !== null
      ) {
        notApplied(
          false,
          "warn",
          "the decision arrived for a row no longer awaiting review",
          {
            ...delivered,
            submissionId: submission.id,
            decision: event.decision,
            status: submission.status,
            creditsAwarded: submission.creditsAwarded,
          },
        );
      }
      const decision =
        event.event === "review.changes" ? "changes" : "rejected";
      await tx.submission.update({
        where: { id: submission.id },
        data: {
          ...sync,
          ...reviewerJustification(review),
          status: "REJECTED",
          reviewedById: null,
          reviewedAt: new Date(),
          reviewReason: (
            review.note_to_maker ||
            (decision === "changes" ? changesWithoutNote : rejectedWithoutNote)
          ).slice(0, 2000),
          ariPhase: "reviewed",
          ariDecision: decision,
        },
      });
      const permanent =
        event.event === "review.rejected" &&
        !teammate &&
        Boolean(submission.projectId) &&
        permanentRejection(event);
      if (permanent && submission.projectId) {
        await markProjectPermanentlyRejected(
          tx,
          submission.projectId,
          (review.note_to_maker || permanentRejectionFallback).slice(0, 500),
        );
      }
      return {
        id: submission.id,
        action: "SUBMISSION_REJECTED",
        description: `${label} ${decision} submission "${submission.title}"${permanent ? " permanently" : ""}`,
        afterValue: {
          ...delivered,
          decision,
          ...(permanent ? { permanent: true } : {}),
        },
      };
    }
    case "review.reverted":
    case "review.requeued": {
      const reset = resetPhase(event.event);
      const reopened = event.event === "review.requeued";
      const reviewerNote = reviewFor(
        event.review,
        event.collaborators,
        teammate,
      ).note_to_maker?.trim();
      let quarantineReason: string | null = null;
      let sharesHours = false;
      try {
        await assertSubmissionCanBeAwarded(tx, submission);
      } catch (error) {
        if (!(error instanceof SubmissionAccountingError)) throw error;
        sharesHours =
          reopened && error instanceof HoursHeldError && error.hold.kind === "sharedHours";
        if (sharesHours || !(error instanceof SubmissionHeldError)) {
          quarantineReason = `${label} reset quarantined; this attempt was not reopened. ${error.message}`;
        }
      }
      await reverseSubmissionCredits(tx, submission);
      await takeBackShipLinks(tx, submission);
      await tx.submission.update({
        where: { id: submission.id },
        data: {
          ...sync,
          status: quarantineReason || !reopened ? "REJECTED" : "SUBMITTED",
          reviewedById: null,
          reviewedAt: quarantineReason || !reopened ? new Date() : null,
          reviewReason:
            (
              (sharesHours ? hoursCheckForMaker : quarantineReason) ??
              (reopened ? null : reviewerNote || revertedReason)
            )?.slice(0, 2000) ?? null,
          creditsAwarded: null,
          ariPhase: reset.phase,
          ariDecision: reopened ? null : "changes",
          hoursCheckAt: null,
          hoursHold: Prisma.DbNull,
          journalEvidence: Prisma.DbNull,
        },
      });
      return {
        id: submission.id,
        action: quarantineReason
          ? "SUBMISSION_REQUEUE_QUARANTINED"
          : "SUBMISSION_REQUEUED",
        description: quarantineReason
          ? `${label} ${reset.detail} submission "${submission.title}"; ${quarantineReason}`
          : `${label} ${reset.detail} submission "${submission.title}"${reopened ? "" : ", changes requested"}`,
        afterValue: {
          ...delivered,
          ariPhase: reset.phase,
          creditsAwarded: null,
          quarantined: Boolean(quarantineReason),
        },
      };
    }
    case "review.fraud": {
      const record = fraudRecord(event.fraud);
      await tx.submission.update({
        where: { id: submission.id },
        data: {
          ariLastSyncAt: new Date(),
          ariFraudCheckedAt: new Date(),
          ...record,
        },
      });

      if (event.fraud.verdict !== "failed") return null;

      log.error(
        {
          ...delivered,
          submissionId: submission.id,
          status: submission.status,
          creditsAwarded: submission.creditsAwarded,
          trustScore: record.ariFraudTrustScore,
        },
        "ari fraud check failed; credits left alone and an admin has to decide",
      );
      return {
        id: submission.id,
        action: "SUBMISSION_FRAUD_FAILED",
        description:
          `${label} failed its fraud check on submission "${submission.title}" (lowest ` +
          `trust score ${record.ariFraudTrustScore ?? "not reported"}). ${label} runs ` +
          `this check before reviewers, so it cannot tell from our side whether ` +
          `credits have already been paid on this submission: they are ` +
          `${submission.creditsAwarded ?? "not"} here and the status is ` +
          `${submission.status}. Nothing was awarded or reversed, because ` +
          `reversing on a verdict that arrives before an approval would take ` +
          `credits back off a submission that was never paid. The submission is ` +
          `listed on the admin attention panel for a deliberate decision.`,
        afterValue: {
          ...delivered,
          verdict: event.fraud.verdict,
          trustScore: record.ariFraudTrustScore,
          checks: record.ariFraudChecks,
          statusAtFraudCheck: submission.status,
          creditsAwardedAtFraudCheck: submission.creditsAwarded,
        },
      };
    }
    case "ship.updated": {
      const shipPhase = (event as { ship_phase?: unknown }).ship_phase;
      const open =
        isAwaitingReview(submission.status) &&
        submission.creditsAwarded === null;
      await tx.submission.update({
        where: { id: submission.id },
        data: {
          ariLastSyncAt: new Date(),
          ...(open && typeof shipPhase === "string" && shipPhase.trim()
            ? { ariPhase: shipPhase.trim().slice(0, 40) }
            : {}),
        },
      });
      return null;
    }
  }
}
