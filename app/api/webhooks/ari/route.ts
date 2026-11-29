import {
  Ari,
  type AriCollaborator,
  type AriKnownWebhookEvent,
  type AriReview,
  type AriWebhookEvent,
} from "@hackclub/ari";
import { findCollaborator, teammateReview, type TeammateIdentity } from "@/lib/ari-team";
import { journalProgramMinutes } from "@/lib/ari-journals";
import type { Prisma, Submission } from "@/generated/prisma/client";
import {
  approvedHoursFrom,
  fraudRecord,
  reviewerJustification,
  type AriReviewWithSeconds,
} from "@/lib/ari-review-fields";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { addCredits } from "@/lib/services/credits.service";
import { auditLog } from "@/lib/audit";
import { creditsForHours } from "@/lib/helpers";
import { projectHasZine } from "@/lib/zine";
import { zineBonusAllowed, zineBonusVerdict, type ZineRepoVerdict } from "@/lib/zineRepo";
import { MAX_REVIEWABLE_HOURS } from "@/lib/constants";
import { isAriEnabled } from "@/lib/ari";
import { isAwaitingReview } from "@/lib/submission-status";
import { notifyMakerOfReview } from "@/lib/services/review-notify.service";
import { rateLimit, RATE_LIMITS, createRateLimitResponse } from "@/lib/rate-limit";
import { readBodyWithLimit, BodyTooLargeError } from "@/lib/http";
import { createLogger } from "@/lib/logger";
import {
  assertSubmissionCanBeAwarded,
  lockSubmissionUser,
  reverseSubmissionCredits,
  SubmissionAccountingError,
} from "@/lib/submission-accounting";

export const dynamic = "force-dynamic";

const APPROVED_WITHOUT_NOTE = "Shipped! Your project's been approved. Nice one.";
const CHANGES_WITHOUT_NOTE =
  "The reviewer asked for changes but didn't write down what. Fix whatever you want and send the project again, or ask us and we'll pass it on.";
const REJECTED_WITHOUT_NOTE =
  "Not approved: the reviewer didn't leave a note. You can change whatever you want and send it again, or ask us about it.";

const ariWebhookLog = createLogger({ component: "ari-webhook" });

type AuditPayload = {
  id: string;
  action: string;
  description: string;
  afterValue: Record<string, unknown>;
};

class DeliveryNotApplied extends Error {
  constructor(
    readonly retry: boolean,
    readonly context: Record<string, unknown>,
    readonly message_: string,
    readonly audit: AuditPayload | null,
    readonly level: "silent" | "warn" | "error",
  ) {
    super(message_);
    this.name = "DeliveryNotApplied";
  }
}

function round(hours: number | null | undefined): string {
  return `${Math.round((hours ?? 0) * 10) / 10}h`;
}

function notApplied(
  retry: boolean,
  level: "silent" | "warn" | "error",
  reason: string,
  context: Record<string, unknown>,
  audit: AuditPayload | null = null,
): never {
  throw new DeliveryNotApplied(retry, context, reason, audit, level);
}

function replayed(deliveryId: string): never {
  notApplied(false, "silent", "delivery already recorded", { deliveryId });
}

function resetPhase(event: "review.reverted" | "review.requeued"): {
  phase: string;
  detail: string;
} {
  if (event === "review.reverted") return { phase: "reverted", detail: "reverted" };
  return { phase: "review", detail: "requeued" };
}

function reviewFor(
  review: AriReview,
  collaborators: AriCollaborator[] | undefined,
  teammate: TeammateIdentity | null,
): AriReview {
  return teammate ? teammateReview(review, findCollaborator(collaborators, teammate)) : review;
}

async function handleEvent(event: AriWebhookEvent, deliveryId: string): Promise<AuditPayload[]> {
  if (event.event === "unknown") {
    ariWebhookLog.warn(
      { deliveryId, eventName: event.event_name },
      "ari webhook carried an event name this build does not handle; acked",
    );
    notApplied(false, "warn", "unknown event name", {
      deliveryId, eventName: event.event_name,
    });
  }

  let zineRepo: ZineRepoVerdict = "notNeeded";
  if (event.event === "review.approved") {
    const approved = await prisma.submission.findUnique({
      where: { id: event.external_id }, select: { projectId: true },
    });
    zineRepo = await zineBonusVerdict(prisma, approved?.projectId ?? null);
    if (zineRepo === "unavailable") {
      notApplied(true, "warn", "could not check the zine in the repo, so the approval was not applied", {
        event: event.event, ariId: event.id, deliveryId, externalId: event.external_id,
      });
    }
  }

  return prisma.$transaction(async (tx) => {
    const receipt = await tx.ariWebhookDelivery.createMany({
      data: [{ deliveryId }], skipDuplicates: true,
    });
    if (!receipt.count) replayed(deliveryId);

    const owner = await tx.submission.findUnique({
      where: { id: event.external_id }, select: { userId: true },
    });
    if (!owner) {
      notApplied(false, "error", "ari webhook names a submission that does not exist here", {
        event: event.event, ariId: event.id, deliveryId, externalId: event.external_id,
      });
    }
    const teammates = await tx.submission.findMany({
      where: { teamLeadSubmissionId: event.external_id },
      select: { id: true, userId: true, user: { select: { email: true, slackId: true } } },
      orderBy: { userId: "asc" },
    });
    const lockOrder = [...new Set([owner.userId, ...teammates.map((row) => row.userId)])].sort();
    for (const userId of lockOrder) await lockSubmissionUser(tx, userId);
    const submission = await tx.submission.findUnique({ where: { id: event.external_id } });
    if (!submission) {
      notApplied(false, "error", "the submission row disappeared between the two reads", {
        event: event.event, ariId: event.id, deliveryId, externalId: event.external_id,
      });
    }
    if (submission.ariSubmissionId && submission.ariSubmissionId !== event.id) {
      notApplied(false, "error", "ari submission identity mismatch", {
        event: event.event, ariId: event.id, deliveryId, externalId: event.external_id,
        storedAriId: submission.ariSubmissionId,
      });
    }

    const audits = [await applyEvent(tx, event, submission, deliveryId, null, zineRepo)];
    for (const teammate of teammates) {
      const row = await tx.submission.findUnique({ where: { id: teammate.id } });
      if (!row) continue;
      try {
        audits.push(await applyEvent(tx, event, row, deliveryId, teammate.user, zineRepo));
      } catch (error) {
        if (!(error instanceof DeliveryNotApplied)) throw error;
        ariWebhookLog.warn(
          { ...error.context, teammateSubmissionId: row.id },
          "a teammate's submission could not take the team decision; the rest of the team was applied",
        );
        if (error.audit) audits.push(error.audit);
      }
    }
    return audits.filter((audit): audit is AuditPayload => audit !== null);
  }, { isolationLevel: "ReadCommitted" });
}

async function applyEvent(
  tx: Prisma.TransactionClient,
  event: AriKnownWebhookEvent,
  submission: Submission,
  deliveryId: string,
  teammate: TeammateIdentity | null,
  zineRepo: ZineRepoVerdict,
): Promise<AuditPayload | null> {
    const sync = teammate
      ? { ariLastSyncAt: new Date() }
      : { ariSubmissionId: event.id, ariLastSyncAt: new Date() };
    const delivered = {
      event: event.event, ariId: event.id, deliveryId, externalId: event.external_id,
      ...(teammate ? { teammateSubmissionId: submission.id } : {}),
    };
    switch (event.event) {
      case "review.approved": {
        const review = reviewFor(event.review, event.collaborators, teammate);
        const read = {
          ...delivered, status: submission.status, creditsAwarded: submission.creditsAwarded,
          ariSubmissionId: submission.ariSubmissionId,
        };
        if (submission.creditsAwarded !== null || submission.status === "ACCEPTED") {
          const approvedHours = approvedHoursFrom(review as AriReviewWithSeconds, {
            payableProgramHours: journalProgramMinutes(submission) / 60,
          });
          ariWebhookLog.warn(
            { ...delivered, submissionId: submission.id, status: submission.status,
              creditsAwarded: submission.creditsAwarded, approvedHours: approvedHours ?? null },
            "ari approved a submission that was already settled; nothing was awarded",
          );
          await tx.submission.update({
            where: { id: submission.id },
            data: {
              ariLastSyncAt: new Date(),
              ...reviewerJustification(review),
            },
          });
          return {
            id: submission.id,
            action: "SUBMISSION_APPROVAL_ALREADY_SETTLED",
            description:
              `Ari sent a NEW approval for submission "${submission.title}" after it ` +
              `was already settled` +
              `${approvedHours == null ? "" : ` (${round(approvedHours)} approved)`}` +
              `. Nothing was awarded and nothing was reversed, which is correct: an ` +
              `award cannot be paid twice. The extra decision is Ari's to resolve, so ` +
              `check the review in Ari before changing anything on our side.`,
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
          notApplied(true, "error", "the submission is no longer awaiting review", {
            ...delivered, submissionId: submission.id, status: submission.status,
            creditsAwarded: submission.creditsAwarded,
          }, {
            id: submission.id,
            action: "SUBMISSION_APPROVAL_NOT_PENDING",
            description:
              `Ari approved submission "${submission.title}", which is ` +
              `${submission.status} here and holds no credits, so the approval could not ` +
              `be applied. Nothing was awarded and nothing was reversed. Ari is asked ` +
              `to retry, and the approval lands if the row is awaiting review again.`,
            afterValue: read,
          });
        }

        let quarantineReason: string | null = null;
        try {
          await assertSubmissionCanBeAwarded(tx, submission);
        } catch (error) {
          if (!(error instanceof SubmissionAccountingError)) throw error;
          quarantineReason = `Ari approved this, but no credits were awarded: ${error.message}`;
        }
        if (quarantineReason) {
          ariWebhookLog.error(
            { ...delivered, submissionId: submission.id, quarantineReason },
            "ari approval refused by our own accounting; the submission is quarantined",
          );
          await tx.submission.update({
            where: { id: submission.id },
            data: {
              ariLastSyncAt: new Date(),
              ...reviewerJustification(review),
              status: "REJECTED", reviewedById: null, reviewedAt: new Date(),
              reviewReason: quarantineReason,
            },
          });
          return {
            id: submission.id,
            action: "SUBMISSION_APPROVAL_QUARANTINED",
            description:
              `Ari approved submission "${submission.title}", which is the branch that ` +
              `pays, and our own accounting refused to let it: ${quarantineReason} ` +
              `The submission is held at REJECTED with that reason instead of being ` +
              `approved, so an admin can verify the original Hackatime source and ` +
              `settle it deliberately.`,
            afterValue: { ...read, quarantineReason },
          };
        }

        const recordedHours = submission.hackatimeHours ?? 0;
        const approvedHours = approvedHoursFrom(review as AriReviewWithSeconds, {
          payableProgramHours: journalProgramMinutes(submission) / 60,
        });

        if (approvedHours == null && (submission.ariSubmissionId || teammate)) {
          ariWebhookLog.warn(
            { ...delivered, submissionId: submission.id, ariSubmissionId: submission.ariSubmissionId },
            "ari approval carried no hours figure for a submission already through ari",
          );
          await tx.submission.update({
            where: { id: submission.id },
            data: {
              ariLastSyncAt: new Date(),
              ...reviewerJustification(review),
            },
          });
          return {
            id: submission.id,
            action: "SUBMISSION_APPROVAL_WITHOUT_HOURS",
            description:
              `Ari approved submission "${submission.title}" but sent no hours figure ` +
              `(neither approved_hours nor approved_minutes, or the figure is not a ` +
              `plausible number of hours), and this submission has ` +
              `been through Ari, so its Hackatime total is cumulative rather than ` +
              `per-ship and cannot stand in. Nothing was credited and the ` +
              `submission is still awaiting review. This is an Ari data problem, not ` +
              `a problem with the maker's project: escalate it to Ari (#hq-ari) ` +
              `rather than editing anything on our side.`,
            afterValue: { ...read, recordedHours, approvedHours: null },
          };
        }

        const creditedHours = approvedHours ?? recordedHours;
        const overCreditCeiling =
          Number.isFinite(creditedHours) && creditedHours > MAX_REVIEWABLE_HOURS;
        const zineBonus = zineBonusAllowed(await projectHasZine(tx, submission.projectId), zineRepo);
        const credits = creditsForHours(creditedHours, { hasZine: zineBonus });
        if (overCreditCeiling) {
          ariWebhookLog.warn(
            { ...delivered, submissionId: submission.id, creditedHours, ceiling: MAX_REVIEWABLE_HOURS },
            "ari approval carried more hours than the single-award credit ceiling; nothing was awarded",
          );
        }

        const note = review.note_to_maker || APPROVED_WITHOUT_NOTE;
        const ceilingSuffix = overCreditCeiling
          ? ` ${round(creditedHours)}h was above our ${MAX_REVIEWABLE_HOURS}h ceiling for a single ` +
            `award, so no credits were paid automatically. An admin will sort this out with you.`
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

        await tx.submission.update({ where: { id: submission.id }, data: {
          ...sync, ...reviewerJustification(review),
          status: "ACCEPTED", creditsAwarded: credits, zineBonus: zineBonus && credits > 0,
          reviewedById: null, reviewedAt: new Date(),
          reviewReason,
          ariApprovedHours: approvedHours ?? null,
          ariPhase: "reviewed", ariDecision: "approved",
        } });
        if (credits > 0) await addCredits({
          userId: submission.userId, amount: credits, type: "EARNED", submissionId: submission.id,
          description: `Credits for accepted submission: ${submission.title}`,
        }, tx);
        return {
          id: submission.id,
          action: "SUBMISSION_ACCEPTED",
          description: overCreditCeiling
            ? `Ari approved submission "${submission.title}" with ${round(creditedHours)}h, above the ${MAX_REVIEWABLE_HOURS}h credit ceiling. Marked ACCEPTED and awarded NOTHING, so this needs a human to award it deliberately.`
            : deflated
            ? `Ari approved submission "${submission.title}" with ${round(approvedHours)}h of ${round(recordedHours)}h tracked${unexplainedDeflation ? " and no stated reason" : ""}`
            : `Ari approved submission "${submission.title}"`,
          afterValue: {
            ...delivered,
            creditsAwarded: credits,
            zineBonus: zineBonus && credits > 0,
            technicalFeaturesCaptured: Boolean(
              review.justification?.technical_features?.trim(),
            ),
            ...(overCreditCeiling
              ? { overCreditCeiling: true, creditedHours, ceiling: MAX_REVIEWABLE_HOURS }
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
      case "review.changes":
      case "review.rejected": {
        const review = reviewFor(event.review, event.collaborators, teammate);
        if (!isAwaitingReview(submission.status) || submission.creditsAwarded !== null) {
          notApplied(false, "warn", "the decision arrived for a row no longer awaiting review", {
            ...delivered, submissionId: submission.id, decision: event.decision,
            status: submission.status, creditsAwarded: submission.creditsAwarded,
          });
        }
        const decision = event.event === "review.changes" ? "changes" : "rejected";
        await tx.submission.update({ where: { id: submission.id }, data: {
          ...sync, ...reviewerJustification(review),
          status: "REJECTED", reviewedById: null, reviewedAt: new Date(),
          reviewReason: (review.note_to_maker
            || (decision === "changes" ? CHANGES_WITHOUT_NOTE : REJECTED_WITHOUT_NOTE)
          ).slice(0, 2000),
          ariPhase: "reviewed", ariDecision: decision,
        } });
        return {
          id: submission.id, action: "SUBMISSION_REJECTED",
          description: `Ari ${decision} submission "${submission.title}"`,
          afterValue: { ...delivered, decision },
        };
      }
      case "review.reverted":
      case "review.requeued": {
        const reset = resetPhase(event.event);
        let quarantineReason: string | null = null;
        try {
          await assertSubmissionCanBeAwarded(tx, submission);
        } catch (error) {
          if (!(error instanceof SubmissionAccountingError)) throw error;
          quarantineReason = `Ari reset quarantined; this attempt was not reopened. ${error.message}`;
        }
        await reverseSubmissionCredits(tx, submission);
        await tx.submission.update({ where: { id: submission.id }, data: {
          ...sync, status: quarantineReason ? "REJECTED" : "SUBMITTED",
          reviewedById: null, reviewedAt: quarantineReason ? new Date() : null,
          reviewReason: quarantineReason, creditsAwarded: null, ariPhase: reset.phase, ariDecision: null,
        } });
        return {
          id: submission.id,
          action: quarantineReason ? "SUBMISSION_REQUEUE_QUARANTINED" : "SUBMISSION_REQUEUED",
          description: quarantineReason
            ? `Ari ${reset.detail} submission "${submission.title}"; ${quarantineReason}`
            : `Ari ${reset.detail} submission "${submission.title}"`,
          afterValue: {
            ...delivered, ariPhase: reset.phase, creditsAwarded: null,
            quarantined: Boolean(quarantineReason),
          },
        };
      }
      case "review.fraud": {
        const record = fraudRecord(event.fraud);
        await tx.submission.update({
          where: { id: submission.id },
          data: { ariLastSyncAt: new Date(), ariFraudCheckedAt: new Date(), ...record },
        });

        if (event.fraud.verdict !== "failed") return null;

        ariWebhookLog.error(
          { ...delivered, submissionId: submission.id, status: submission.status,
            creditsAwarded: submission.creditsAwarded, trustScore: record.ariFraudTrustScore },
          "ari fraud check failed; credits left alone and an admin has to decide",
        );
        return {
          id: submission.id,
          action: "SUBMISSION_FRAUD_FAILED",
          description:
            `Ari failed its fraud check on submission "${submission.title}" (lowest ` +
            `trust score ${record.ariFraudTrustScore ?? "not reported"}). Ari runs ` +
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
      case "ship.updated":
        await tx.submission.update({ where: { id: submission.id }, data: { ariLastSyncAt: new Date() } });
        return null;
    }
}

async function deliver(event: AriWebhookEvent, deliveryId: string): Promise<Response> {
  let audits: AuditPayload[];
  try {
    audits = await handleEvent(event, deliveryId);
  } catch (error) {
    if (!(error instanceof DeliveryNotApplied)) throw error;
    if (error.level !== "silent") {
      ariWebhookLog[error.level](
        error.context,
        error.retry
          ? "ari webhook could not be applied, so ari is asked to retry"
          : "ari webhook had nothing to apply",
      );
    }
    if (error.audit) {
      await auditLog({
        entityType: "Submission", entityId: error.audit.id, action: error.audit.action,
        actor: "ari", actorType: "SYSTEM",
        afterValue: error.audit.afterValue,
        description: error.audit.description,
      });
    }
    return new Response(
      error.retry ? "Delivery not applied." : null,
      { status: error.retry ? 503 : 204 },
    );
  }

  if (audits.length > 0) revalidatePath("/me/projects");
  for (const audit of audits) {
    await auditLog({
      entityType: "Submission", entityId: audit.id, action: audit.action,
      actor: "ari", actorType: "SYSTEM",
      afterValue: audit.afterValue,
      description: audit.description,
    });
    if (audit.action === "SUBMISSION_ACCEPTED" || audit.action === "SUBMISSION_REJECTED") {
      await notifyMakerOfReview(audit.id);
    }
    if (audit.action === "SUBMISSION_ACCEPTED") {
      try {
        const { pushFinalSubmission } = await import("@/lib/unified");
        const pushed = await pushFinalSubmission(audit.id);
        if (!pushed.ok) {
          ariWebhookLog.error(
            { submissionId: audit.id, err: pushed.error },
            "the unified handoff failed after an ari approval settled; the record is flagged for retry",
          );
        }
      } catch (e) {
        ariWebhookLog.error(
          { submissionId: audit.id, err: e instanceof Error ? e.message : String(e) },
          "the unified handoff threw after an ari approval settled; the record is flagged for retry",
        );
      }
    }
  }
  return new Response(null, { status: 204 });
}

const MAX_WEBHOOK_BYTES = 256 * 1024;

const handler = async (request: Request): Promise<Response> => {
  const secret = isAriEnabled() ? process.env.ARI_WEBHOOK_SECRET : null;
  if (!secret) return new Response("Ari webhooks are not configured.", { status: 503 });

  const rl = await rateLimit(request, RATE_LIMITS.ariWebhook);
  if (!rl.allowed) return createRateLimitResponse(rl);

  let raw: Uint8Array;
  try {
    raw = await readBodyWithLimit(request, MAX_WEBHOOK_BYTES);
  } catch (e) {
    if (e instanceof BodyTooLargeError) {
      ariWebhookLog.error(
        { err: e instanceof Error ? e.message : String(e) },
        "an ari delivery exceeded the read limit; answering 503 so ari retries instead of failing it for good",
      );
      return new Response("Payload too large", { status: 503 });
    }
    throw e;
  }

  const bounded = new Request(request, { body: raw as unknown as BodyInit });

  let reachedHandler = false;
  const response = await Ari.webhooks.createHandler({
    secret,
    async on_event(event, context) {
      reachedHandler = true;
      return deliver(event, context.delivery_id);
    },
  })(bounded);

  if (!reachedHandler && response.status === 400) {
    ariWebhookLog.warn(
      {
        hasSignature: request.headers.has("x-ari-signature"),
        hasTimestamp: request.headers.has("x-ari-timestamp"),
        hasDeliveryId: request.headers.has("x-ari-delivery-id"),
      },
      "rejected an ari webhook that failed verification",
    );
  }
  return response;
};

export const POST = handler;
