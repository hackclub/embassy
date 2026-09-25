import { Ari, type AriWebhookEvent } from "@hackclub/ari";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { addCredits } from "@/lib/services/credits.service";
import { auditLog } from "@/lib/audit";
import { creditsForHours } from "@/lib/helpers";
import { isAriEnabled } from "@/lib/ari";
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
    // INSERT ... ON CONFLICT DO NOTHING waits for a concurrent identical
    // delivery to commit, without aborting this transaction on a unique error.
    // Its receipt rolls back with any failed state/ledger mutation.
    const receipt = await tx.ariWebhookDelivery.createMany({
      data: [{ deliveryId }], skipDuplicates: true,
    });
    if (!receipt.count) return null;

    const owner = await tx.submission.findUnique({
      where: { id: event.external_id }, select: { userId: true },
    });
    if (!owner) return null; // rescinded/deleted: acknowledge without an award
    await lockSubmissionUser(tx, owner.userId);
    // All decisions, especially the reversal amount, use this post-lock read.
    const submission = await tx.submission.findUnique({ where: { id: event.external_id } });
    if (!submission) return null;
    if (submission.ariSubmissionId && submission.ariSubmissionId !== event.id) {
      throw new Error("Ari submission identity mismatch");
    }

    const sync = { ariSubmissionId: event.id, ariLastSyncAt: new Date() };
    switch (event.event) {
      case "review.approved": {
        if (submission.creditsAwarded !== null || submission.status === "ACCEPTED") {
          return null; // a distinct duplicate approval also must not pay twice
        }
        // Rejected attempts must be explicitly requeued before another award.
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
        // A rejection cannot erase an existing award; Ari must send a reset.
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
        // Reopening reserves time just like creation/approval. Take the same
        // source lock (after the user lock), including across account owners.
        // A replacement may have reserved this rejected attempt's source already.
        let quarantineReason: string | null = null;
        try {
          await assertSubmissionCanBeAwarded(tx, submission);
        } catch (error) {
          if (!(error instanceof SubmissionAccountingError)) throw error;
          quarantineReason = `Ari reset quarantined; this attempt was not reopened. ${error.message}`;
        }
        // Even conflicting/unknown sources must lose their old award. Keep this
        // in the receipt transaction; a second reset reads a null award.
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
  // The card is server-rendered from the submission row, so a maker would
  // otherwise keep seeing the pre-decision state until they hit reload.
  if (audit) revalidatePath("/me");
}

const handler = (request: Request): Promise<Response> => {
  const secret = isAriEnabled() ? process.env.ARI_WEBHOOK_SECRET : null;
  if (!secret) return Promise.resolve(new Response("Ari webhooks are not configured.", { status: 503 }));
  return Ari.webhooks.createHandler({
    secret,
    async on_event(event, context) {
      await handleEvent(event, context.delivery_id);
    },
  })(request);
};

export const POST = handler;
