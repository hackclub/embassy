import { Ari, type AriWebhookEvent } from "@hackclub/ari";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { addCredits } from "@/lib/services/credits.service";
import { auditLog } from "@/lib/audit";
import { creditsForHours } from "@/lib/helpers";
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
    if (!owner) return null; // rescinded/deleted: acknowledge without an award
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
          return null;
        }
        if (submission.status !== "SUBMITTED") return null;
        await assertSubmissionCanBeAwarded(tx, submission);
        const credits = creditsForHours(submission.hackatimeHours ?? 0);
        await tx.submission.update({ where: { id: submission.id }, data: {
          ...sync, status: "ACCEPTED", creditsAwarded: credits,
          reviewedById: null, reviewedAt: new Date(),
          reviewReason: (event.review.note_to_maker || "Approved by Ari.").slice(0, 2000),
          ariPhase: "reviewed", ariDecision: "approved",
        } });
        if (credits > 0) await addCredits({
          userId: submission.userId, amount: credits, type: "EARNED", submissionId: submission.id,
          description: `Credits for accepted submission: ${submission.title}`,
        }, tx);
        return { id: submission.id, action: "SUBMISSION_ACCEPTED", description: `Ari approved submission "${submission.title}"` };
      }
      case "review.changes":
      case "review.rejected": {
        if (submission.status !== "SUBMITTED" || submission.creditsAwarded !== null) return null;
        const decision = event.event === "review.changes" ? "changes" : "rejected";
        await tx.submission.update({ where: { id: submission.id }, data: {
          ...sync, status: "REJECTED", reviewedById: null, reviewedAt: new Date(),
          reviewReason: (event.review.note_to_maker || "Not approved — the reviewer left no note.").slice(0, 2000),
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
    actor: "ari", actorType: "SYSTEM", afterValue: { event: event.event, ariId: event.id },
    description: audit.description,
  });
  if (audit) revalidatePath("/me");
  // Finals-only Unified handoff, best-effort after commit: failures land in
  // Submission.unifiedError, never in the award.
  if (audit?.action === "SUBMISSION_ACCEPTED") {
    try {
      const { pushFinalSubmission } = await import("@/lib/unified");
      await pushFinalSubmission(audit.id);
    } catch (e) {
      console.warn(`[ari] unified handoff failed for ${audit.id}:`, e);
    }
  }
}

/**
 * Cap on the webhook body.
 *
 * The Ari SDK buffers the entire request with `await request.arrayBuffer()`
 * before it checks `X-Ari-Signature`, and Next.js route handlers have no
 * `bodySizeLimit` (`serverActions.bodySizeLimit` does not apply). So an
 * unauthenticated caller could POST an arbitrarily large body and force the
 * allocation on every replica before ever reaching the HMAC check.
 *
 * The payload is a single submission object, so 256 KiB is generous. This only
 * bounds how many bytes are buffered -- it does not move verification earlier:
 * the SDK still verifies the HMAC over exactly these bytes and still rejects a
 * bad or missing signature with 400 before `on_event` runs.
 */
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

  // Hand the SDK a Request carrying the very bytes we just read, so the
  // signature is still computed over the original payload.
  const bounded = new Request(request, { body: raw as unknown as BodyInit });

  return Ari.webhooks.createHandler({
    secret,
    async on_event(event, context) {
      await handleEvent(event, context.delivery_id);
    },
  })(bounded);
};

export const POST = handler;
