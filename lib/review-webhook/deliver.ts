import type { AriWebhookEvent } from "@hackclub/ari";
import { revalidatePath } from "next/cache";
import type { TeammateIdentity } from "@/lib/ari-team";
import { auditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { platformHolding } from "@/lib/review-platform";
import { notifyMakerOfReview } from "@/lib/services/review-notify.service";
import { lockSubmissionUser } from "@/lib/submission-accounting";
import { applyEvent } from "./apply";
import {
  DeliveryNotApplied,
  notApplied,
  replayed,
  type AuditPayload,
  type ReviewSource,
} from "./shared";
import { applyStageEvent, stageEventNames } from "./stage";
import { eventSequence } from "./v2";

type Loose = Record<string, unknown>;

function deliveryKey(source: ReviewSource, deliveryId: string): string {
  return source.actor === "ari" ? deliveryId : `${source.actor}:${deliveryId}`;
}

async function handleEvent(
  event: AriWebhookEvent,
  deliveryId: string,
  source: ReviewSource,
): Promise<AuditPayload[]> {
  const { log } = source;
  let eventName: string;
  let identity: { id: string; externalId: string };
  let stagePayload: Loose | null = null;
  if (event.event === "unknown") {
    const payload = event.payload;
    const stageEvent =
      source.actor === "thesis" && stageEventNames.has(event.event_name);
    if (
      !stageEvent ||
      typeof payload.external_id !== "string" ||
      typeof payload.id !== "string"
    ) {
      log.warn(
        { deliveryId, eventName: event.event_name },
        "webhook carried an event name this build does not handle; acked",
      );
      notApplied(false, "warn", "unknown event name", {
        deliveryId,
        eventName: event.event_name,
      });
    }
    eventName = event.event_name;
    identity = {
      id: payload.id as string,
      externalId: payload.external_id as string,
    };
    stagePayload = payload;
  } else {
    eventName = event.event;
    identity = { id: event.id, externalId: event.external_id };
  }
  const sequence = eventSequence(stagePayload ?? event);
  const context = {
    event: eventName,
    ariId: identity.id,
    deliveryId,
    externalId: identity.externalId,
  };

  return prisma.$transaction(
    async (tx) => {
      const receipt = await tx.ariWebhookDelivery.createMany({
        data: [{ deliveryId: deliveryKey(source, deliveryId) }],
        skipDuplicates: true,
      });
      if (!receipt.count) replayed(deliveryId);

      const owner = await tx.submission.findUnique({
        where: { id: identity.externalId },
        select: { userId: true },
      });
      if (!owner) {
        notApplied(
          false,
          "error",
          "webhook names a submission that does not exist here",
          context,
        );
      }
      const teammates = await tx.submission.findMany({
        where: { teamLeadSubmissionId: identity.externalId },
        select: {
          id: true,
          userId: true,
          user: { select: { email: true, slackId: true } },
        },
        orderBy: { userId: "asc" },
      });
      const lockOrder = [
        ...new Set([owner.userId, ...teammates.map((row) => row.userId)]),
      ].sort();
      for (const userId of lockOrder) await lockSubmissionUser(tx, userId);
      const submission = await tx.submission.findUnique({
        where: { id: identity.externalId },
      });
      if (!submission) {
        notApplied(
          false,
          "error",
          "the submission row disappeared between the two reads",
          context,
        );
      }
      const holder = platformHolding(submission);
      if (holder && holder !== source.platform) {
        notApplied(
          false,
          "warn",
          "delivery from a platform that does not hold this ship; ignored",
          {
            ...context,
            heldBy: holder,
          },
        );
      }
      if (
        submission.ariSubmissionId &&
        submission.ariSubmissionId !== identity.id
      ) {
        notApplied(false, "error", "review ship identity mismatch", {
          ...context,
          storedAriId: submission.ariSubmissionId,
        });
      }
      if (
        typeof submission.reviewSequence === "number" &&
        (sequence === null || sequence <= submission.reviewSequence)
      ) {
        notApplied(
          false,
          "warn",
          "delivery is not newer than the last applied sequence",
          {
            ...context,
            sequence,
            appliedSequence: submission.reviewSequence,
          },
        );
      }

      const audits: Array<AuditPayload | null> = [];
      if (stagePayload) {
        await applyStageEvent(tx, eventName, stagePayload, submission);
      } else if (event.event !== "unknown") {
        audits.push(
          await applyEvent(tx, event, submission, deliveryId, null, source),
        );
        for (const teammate of teammates) {
          const row = await tx.submission.findUnique({
            where: { id: teammate.id },
          });
          if (!row) continue;
          try {
            audits.push(
              await applyEvent(
                tx,
                event,
                row,
                deliveryId,
                teammate.user as TeammateIdentity,
                source,
              ),
            );
          } catch (error) {
            if (!(error instanceof DeliveryNotApplied)) throw error;
            log.warn(
              { ...error.context, teammateSubmissionId: row.id },
              "a teammate's submission could not take the team decision; the rest of the team was applied",
            );
            if (error.audit) audits.push(error.audit);
          }
        }
      }
      if (sequence !== null) {
        await tx.submission.update({
          where: { id: submission.id },
          data: { reviewSequence: sequence },
        });
      }
      return audits.filter((audit): audit is AuditPayload => audit !== null);
    },
    { isolationLevel: "ReadCommitted" },
  );
}

export async function deliverReviewEvent(
  event: AriWebhookEvent,
  deliveryId: string,
  source: ReviewSource,
): Promise<Response> {
  const { log, actor, label } = source;
  let audits: AuditPayload[];
  try {
    audits = await handleEvent(event, deliveryId, source);
  } catch (error) {
    if (!(error instanceof DeliveryNotApplied)) throw error;
    if (error.level !== "silent") {
      log[error.level](
        { ...error.context, reason: error.message_ },
        error.retry
          ? `${actor} webhook could not be applied, so ${label} is asked to retry`
          : `${actor} webhook had nothing to apply`,
      );
    }
    if (error.audit) {
      await auditLog({
        entityType: "Submission",
        entityId: error.audit.id,
        action: error.audit.action,
        actor,
        actorType: "SYSTEM",
        afterValue: error.audit.afterValue,
        description: error.audit.description,
      });
    }
    return new Response(error.retry ? "Delivery not applied." : null, {
      status: error.retry ? 503 : 204,
    });
  }

  if (audits.length > 0) revalidatePath("/me/projects");
  for (const audit of audits) {
    await auditLog({
      entityType: "Submission",
      entityId: audit.id,
      action: audit.action,
      actor,
      actorType: "SYSTEM",
      afterValue: audit.afterValue,
      description: audit.description,
    });
    if (
      audit.action === "SUBMISSION_ACCEPTED" ||
      audit.action === "SUBMISSION_REJECTED"
    ) {
      await notifyMakerOfReview(audit.id);
    }
    if (audit.action === "SUBMISSION_ACCEPTED") {
      try {
        const { pushFinalSubmission } = await import("@/lib/unified");
        const pushed = await pushFinalSubmission(audit.id);
        if (!pushed.ok) {
          log.error(
            { submissionId: audit.id, err: pushed.error },
            `the unified handoff failed after a ${label} approval settled; the record is flagged for retry`,
          );
        }
      } catch (e) {
        log.error(
          {
            submissionId: audit.id,
            err: e instanceof Error ? e.message : String(e),
          },
          `the unified handoff threw after a ${label} approval settled; the record is flagged for retry`,
        );
      }
    }
  }
  return new Response(null, { status: 204 });
}
