import { Ari, type AriReview, type AriWebhookEvent } from "@hackclub/ari";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { addCredits } from "@/lib/services/credits.service";
import { auditLog } from "@/lib/audit";
import { creditsForHours } from "@/lib/helpers";
import { MAX_REVIEWABLE_HOURS } from "@/lib/constants";
import { isAriEnabled } from "@/lib/ari";
import { rateLimit, RATE_LIMITS, createRateLimitResponse } from "@/lib/rate-limit";
import { readBodyWithLimit, BodyTooLargeError } from "@/lib/http";
import {
  assertSubmissionCanBeAwarded,
  lockSubmissionUser,
  reverseSubmissionCredits,
  SubmissionAccountingError,
} from "@/lib/submission-accounting";

export const dynamic = "force-dynamic";

const APPROVED_WITHOUT_NOTE = "Shipped! Your project's been approved. Nice one.";
const CHANGES_WITHOUT_NOTE =
  "The reviewer asked for changes but didn't write down what. Fix whatever you want and send the project again — or ask us and we'll pass it on.";
const REJECTED_WITHOUT_NOTE =
  "Not approved — the reviewer didn't leave a note. You can change whatever you want and send it again, or ask us about it.";

function round(hours: number | null | undefined): string {
  return `${Math.round((hours ?? 0) * 10) / 10}h`;
}

export type AriReviewWithSeconds = AriReview & {
  approved_seconds?: number | null;
  seconds_breakdown?: {
    hackatime?: number | null;
    journals?: number | null;
    lapse?: number | null;
    program?: number | null;
  } | null;
};

export function approvedHoursFrom(review: {
  approved_seconds?: number | null;
  approved_minutes?: number | null;
  approved_hours?: number | null;
}): number | undefined {
  if (review.approved_seconds != null) return review.approved_seconds / 3600;
  if (review.approved_minutes != null) return review.approved_minutes / 60;
  if (review.approved_hours != null) return review.approved_hours;
  return undefined;
}

export function reviewerJustification(review: AriReview): {
  ariTechnicalFeatures?: string;
  ariHackatimeProjects?: string;
} {
  const justification = review.justification;
  return {
    ...(justification?.technical_features?.trim()
      ? { ariTechnicalFeatures: justification.technical_features }
      : {}),
    ...(justification?.hackatime_projects?.trim()
      ? { ariHackatimeProjects: justification.hackatime_projects }
      : {}),
  };
}

async function handleEvent(event: AriWebhookEvent, deliveryId: string): Promise<void> {
  if (event.event === "unknown") {
    console.warn(`[ari] unknown event ${event.event_name}, acked`);
    return;
  }

  const audit = await prisma.$transaction(async (tx) => {
    const receipt = await tx.ariWebhookDelivery.createMany({
      data: [{ deliveryId }], skipDuplicates: true,
    });
    if (!receipt.count) return null;

    const owner = await tx.submission.findUnique({
      where: { id: event.external_id }, select: { userId: true },
    });
    if (!owner) return null;
    await lockSubmissionUser(tx, owner.userId);
    const submission = await tx.submission.findUnique({ where: { id: event.external_id } });
    if (!submission) return null;
    if (submission.ariSubmissionId && submission.ariSubmissionId !== event.id) {
      throw new Error("Ari submission identity mismatch");
    }

    const sync = { ariSubmissionId: event.id, ariLastSyncAt: new Date() };
    switch (event.event) {
      case "review.approved": {
        if (submission.creditsAwarded !== null || submission.status === "ACCEPTED") {
          const approvedHours = approvedHoursFrom(event.review as AriReviewWithSeconds);
          console.warn(
            `[ari] approval for already-settled submission ${submission.id} (delivery ${deliveryId}); credits unchanged`,
          );
          await tx.submission.update({
            where: { id: submission.id },
            data: {
              ariLastSyncAt: new Date(),
              ...reviewerJustification(event.review),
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
              event: event.event,
              ariId: event.id,
              deliveryId,
              status: submission.status,
              creditsAwarded: submission.creditsAwarded,
              approvedHours: approvedHours ?? null,
              technicalFeaturesCaptured: Boolean(
                event.review.justification?.technical_features?.trim(),
              ),
            },
          };
        }
        if (submission.status !== "SUBMITTED") return null;
        await assertSubmissionCanBeAwarded(tx, submission);

        const recordedHours = submission.hackatimeHours ?? 0;
        const approvedHours = approvedHoursFrom(event.review as AriReviewWithSeconds);

        if (approvedHours == null && submission.ariSubmissionId) {
          console.warn(
            `[ari] approval for ${submission.id} arrived with no approved_hours or approved_minutes; refused (Ari data problem)`,
          );
          await tx.submission.update({
            where: { id: submission.id },
            data: {
              ariLastSyncAt: new Date(),
              ...reviewerJustification(event.review),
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
            afterValue: {
              event: event.event,
              ariId: event.id,
              deliveryId,
              status: submission.status,
              ariSubmissionId: submission.ariSubmissionId,
              recordedHours,
              approvedHours: null,
            },
          };
        }

        const creditedHours = approvedHours ?? recordedHours;
        const overCreditCeiling =
          Number.isFinite(creditedHours) && creditedHours > MAX_REVIEWABLE_HOURS;
        const credits = creditsForHours(creditedHours);
        if (overCreditCeiling) {
          console.warn(
            `[ari] approval for ${submission.id} carried ${creditedHours}h, above the ` +
              `${MAX_REVIEWABLE_HOURS}h credit ceiling. Awarded nothing and marked ACCEPTED, ` +
              `so a human has to award it deliberately.`,
          );
        }

        const note = event.review.note_to_maker || APPROVED_WITHOUT_NOTE;
        const ceilingSuffix = overCreditCeiling
          ? ` ${round(creditedHours)}h was above our ${MAX_REVIEWABLE_HOURS}h ceiling for a single ` +
            `award, so no credits were paid automatically. An admin will sort this out with you.`
          : "";
        const deflated =
          approvedHours != null && Math.abs(approvedHours - recordedHours) >= 0.05;
        const unexplainedDeflation =
          deflated && !(event.review.justification?.deflation_reason ?? "").trim();
        const reviewReason = deflated
          ? `${note.slice(0, 1800)}\n\nHours: ${round(approvedHours)} counted (${round(recordedHours)} tracked).${
              unexplainedDeflation
                ? " The reviewer didn't say why, so if that looks wrong, ask us and we'll query it."
                : ""
            }${ceilingSuffix}`
          : `${note.slice(0, 2000)}${ceilingSuffix}`;

        await tx.submission.update({ where: { id: submission.id }, data: {
          ...sync, ...reviewerJustification(event.review),
          status: "ACCEPTED", creditsAwarded: credits,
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
            event: event.event,
            ariId: event.id,
            creditsAwarded: credits,
            technicalFeaturesCaptured: Boolean(
              event.review.justification?.technical_features?.trim(),
            ),
            ...(overCreditCeiling
              ? { overCreditCeiling: true, creditedHours, ceiling: MAX_REVIEWABLE_HOURS }
              : {}),
            ...(deflated
              ? {
                  recordedHours,
                  approvedHours,
                  deflationReason: event.review.justification?.deflation_reason ?? null,
                  unexplainedDeflation,
                }
              : {}),
          },
        };
      }
      case "review.changes":
      case "review.rejected": {
        if (submission.status !== "SUBMITTED" || submission.creditsAwarded !== null) return null;
        const decision = event.event === "review.changes" ? "changes" : "rejected";
        await tx.submission.update({ where: { id: submission.id }, data: {
          ...sync, ...reviewerJustification(event.review),
          status: "REJECTED", reviewedById: null, reviewedAt: new Date(),
          reviewReason: (event.review.note_to_maker
            || (decision === "changes" ? CHANGES_WITHOUT_NOTE : REJECTED_WITHOUT_NOTE)
          ).slice(0, 2000),
          ariPhase: "reviewed", ariDecision: decision,
        } });
        return { id: submission.id, action: "SUBMISSION_REJECTED", description: `Ari ${decision} submission "${submission.title}"` };
      }
      case "review.reverted":
      case "review.requeued": {
        let quarantineReason: string | null = null;
        try {
          await assertSubmissionCanBeAwarded(tx, submission);
        } catch (error) {
          if (!(error instanceof SubmissionAccountingError)) throw error;
          quarantineReason = `Ari reset quarantined; this attempt was not reopened. ${error.message}`;
        }
        await reverseSubmissionCredits(tx, submission);
        const phase = event.event === "review.reverted" ? "reverted" : "requeued";
        await tx.submission.update({ where: { id: submission.id }, data: {
          ...sync, status: quarantineReason ? "REJECTED" : "SUBMITTED",
          reviewedById: null, reviewedAt: quarantineReason ? new Date() : null,
          reviewReason: quarantineReason, creditsAwarded: null, ariPhase: phase, ariDecision: null,
        } });
        return {
          id: submission.id,
          action: quarantineReason ? "SUBMISSION_REQUEUE_QUARANTINED" : "SUBMISSION_REQUEUED",
          description: quarantineReason ? `Ari ${phase} submission "${submission.title}"; ${quarantineReason}` : `Ari ${phase} submission "${submission.title}"`,
        };
      }
      case "ship.updated":
      case "review.fraud":
        await tx.submission.update({ where: { id: submission.id }, data: { ariLastSyncAt: new Date() } });
        if (event.event === "review.fraud" && event.fraud.verdict === "failed") {
          console.warn(`[ari] fraud check failed for ${event.external_id}`);
        }
        return null;
    }
  }, { isolationLevel: "ReadCommitted" });

  if (audit) await auditLog({
    entityType: "Submission", entityId: audit.id, action: audit.action,
    actor: "ari", actorType: "SYSTEM",
    afterValue: "afterValue" in audit ? audit.afterValue : { event: event.event, ariId: event.id },
    description: audit.description,
  });
  if (audit) revalidatePath("/me");
  if (audit?.action === "SUBMISSION_ACCEPTED") {
    try {
      const { pushFinalSubmission } = await import("@/lib/unified");
      await pushFinalSubmission(audit.id);
    } catch (e) {
      console.warn(`[ari] unified handoff failed for ${audit.id}:`, e);
    }
  }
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
      return new Response("Payload too large", { status: 413 });
    }
    throw e;
  }

  const bounded = new Request(request, { body: raw as unknown as BodyInit });

  return Ari.webhooks.createHandler({
    secret,
    async on_event(event, context) {
      await handleEvent(event, context.delivery_id);
    },
  })(bounded);
};

export const POST = handler;
