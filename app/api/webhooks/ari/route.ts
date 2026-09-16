import { Ari, type AriWebhookEvent } from "@hackclub/ari";
import { prisma } from "@/lib/prisma";
import { addCredits } from "@/lib/services/credits.service";
import { auditLog } from "@/lib/audit";
import { creditsForHours } from "@/lib/helpers";
import { isAriEnabled } from "@/lib/ari";

export const dynamic = "force-dynamic";

function getSecret(): string | null {
  if (!isAriEnabled()) return null;
  return process.env.ARI_WEBHOOK_SECRET ?? null;
}

async function alreadyDelivered(deliveryId: string): Promise<boolean> {
  const existing = await prisma.ariWebhookDelivery.findUnique({
    where: { deliveryId },
    select: { deliveryId: true },
  });
  return existing !== null;
}

async function applyApproved(
  submissionId: string,
  ariId: string,
  reason: string,
  deliveryId: string,
): Promise<void> {
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: { id: true, userId: true, title: true, hackatimeHours: true, creditsAwarded: true },
  });
  if (!submission) return;

  const credits = creditsForHours(submission.hackatimeHours ?? 0);
  const safeReason = reason.slice(0, 2000);

  await prisma.$transaction(async (tx) => {
    const claimed = await tx.submission.updateMany({
      where: { id: submission.id, creditsAwarded: null },
      data: {
        status: "ACCEPTED",
        creditsAwarded: credits,
        reviewedById: null,
        reviewedAt: new Date(),
        reviewReason: safeReason,
        ariSubmissionId: ariId,
        ariPhase: "reviewed",
        ariDecision: "approved",
        ariLastSyncAt: new Date(),
      },
    });
    if (claimed.count === 0) {
      await tx.submission.update({
        where: { id: submission.id },
        data: {
          ariSubmissionId: ariId,
          ariPhase: "reviewed",
          ariDecision: "approved",
          ariLastSyncAt: new Date(),
        },
      });
    } else if (credits > 0) {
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
    }
    await tx.ariWebhookDelivery.create({ data: { deliveryId } });
  });

  await auditLog({
    entityType: "Submission",
    entityId: submission.id,
    action: "SUBMISSION_ACCEPTED",
    actor: "ari",
    actorType: "SYSTEM",
    afterValue: { decision: "approved", ariId },
    description: `Ari approved submission "${submission.title}"`,
  });
}

async function applyRejected(
  submissionId: string,
  ariId: string,
  decision: "changes" | "rejected",
  reason: string,
  deliveryId: string,
): Promise<void> {
  const updated = await prisma.submission.updateMany({
    where: { id: submissionId, status: "SUBMITTED" },
    data: {
      status: "REJECTED",
      reviewedById: null,
      reviewedAt: new Date(),
      reviewReason: reason.slice(0, 2000),
      ariSubmissionId: ariId,
      ariPhase: "reviewed",
      ariDecision: decision,
      ariLastSyncAt: new Date(),
    },
  });
  if (updated.count === 0) return;

  await prisma.ariWebhookDelivery.create({ data: { deliveryId } });
  await auditLog({
    entityType: "Submission",
    entityId: submissionId,
    action: "SUBMISSION_REJECTED",
    actor: "ari",
    actorType: "SYSTEM",
    afterValue: { decision, ariId },
    description: `Ari ${decision === "changes" ? "requested changes on" : "rejected"} submission ${submissionId}`,
  });
}

async function applyReset(
  submissionId: string,
  ariId: string,
  phase: "reverted" | "requeued",
  deliveryId: string,
): Promise<void> {
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: { id: true, userId: true, title: true, creditsAwarded: true },
  });
  if (!submission) return;

  await prisma.$transaction(async (tx) => {
    await tx.submission.update({
      where: { id: submission.id },
      data: {
        status: "SUBMITTED",
        reviewedById: null,
        reviewedAt: null,
        reviewReason: null,
        creditsAwarded: null,
        ariSubmissionId: ariId,
        ariPhase: phase,
        ariDecision: null,
        ariLastSyncAt: new Date(),
      },
    });
    if (submission.creditsAwarded && submission.creditsAwarded > 0) {
      await tx.creditTransaction.create({
        data: {
          userId: submission.userId,
          amount: -submission.creditsAwarded,
          type: "ADJUSTED",
          submissionId: submission.id,
          description: `Reversed credits for reverted submission: ${submission.title}`,
        },
      });
      await tx.user.update({
        where: { id: submission.userId },
        data: { creditsBalance: { decrement: submission.creditsAwarded } },
      });
    }
    await tx.ariWebhookDelivery.create({ data: { deliveryId } });
  });

  await auditLog({
    entityType: "Submission",
    entityId: submission.id,
    action: "SUBMISSION_REQUEUED",
    actor: "ari",
    actorType: "SYSTEM",
    afterValue: { phase, ariId },
    description: `Ari ${phase} submission "${submission.title}"`,
  });
}

async function touchSync(submissionId: string, deliveryId: string): Promise<void> {
  await prisma.submission.updateMany({
    where: { id: submissionId },
    data: { ariLastSyncAt: new Date() },
  });
  await prisma.ariWebhookDelivery
    .create({ data: { deliveryId } })
    .catch(() => undefined);
}

async function handleEvent(
  event: AriWebhookEvent,
  deliveryId: string,
): Promise<void> {
  if (event.event === "unknown") {
    console.warn(`[ari] unknown event ${event.event_name}, acked`);
    return;
  }
  if (await alreadyDelivered(deliveryId)) return;

  switch (event.event) {
    case "ship.updated":
      await touchSync(event.external_id, deliveryId);
      break;
    case "review.approved":
      await applyApproved(
        event.external_id,
        event.id,
        event.review.note_to_maker || "Approved by Ari.",
        deliveryId,
      );
      break;
    case "review.changes":
    case "review.rejected":
      await applyRejected(
        event.external_id,
        event.id,
        event.event === "review.changes" ? "changes" : "rejected",
        event.review.note_to_maker || "Not approved. See Ari for details.",
        deliveryId,
      );
      break;
    case "review.reverted":
    case "review.requeued":
      await applyReset(event.external_id, event.id, event.event.slice(7) as "reverted" | "requeued", deliveryId);
      break;
    case "review.fraud":
      await touchSync(event.external_id, deliveryId);
      if (event.fraud.verdict === "failed") {
        console.warn(`[ari] fraud check failed for ${event.external_id}`);
      }
      break;
  }
}

const handler = (request: Request): Promise<Response> => {
  const secret = getSecret();
  if (!secret) {
    return Promise.resolve(
      new Response("Ari webhooks are not configured.", { status: 503 }),
    );
  }
  return Ari.webhooks.createHandler({
    secret,
    async on_event(event, context) {
      await handleEvent(event, context.delivery_id);
    },
  })(request);
};

export const POST = handler;
