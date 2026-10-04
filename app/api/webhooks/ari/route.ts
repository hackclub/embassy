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

/**
 * Fallback notes for a decision that arrives with no `note_to_maker`.
 *
 * These are what the maker actually reads on their ticket, so they are written
 * for a teenager, not for the log. Three rules they follow:
 *
 * 1. Credit the humans, not the platform. Ari is the pipe the review comes
 *    through; the people of the YSWS org made the call. "Approved by Ari." told
 *    a maker that a piece of software approved their project.
 * 2. Never invent a reason. A reviewer who wrote nothing gets an honest "they
 *    didn't leave a note" — CONTEXT.md R10 is about vague rejections, and
 *    manufacturing one would be the same failure in a nicer outfit.
 * 3. Always name a next step. A decision the maker cannot act on is a dead end,
 *    and the maker's real response to a dead end is a DM to the orgs
 *    (CONTEXT.md R11). No turnaround time is promised anywhere in this copy —
 *    we don't control reviewer queue depth and won't promise what we can't
 *    commit to (OPEN_QUESTIONS Q8).
 *
 * There is no reviewer org on a submission to attribute a decision to
 * (`Submission.orgId` is the maker's own org, and `reviewedById` is null for
 * every Ari decision), so none is named.
 */
const APPROVED_WITHOUT_NOTE = "Shipped! Your project's been approved. Nice one.";
const CHANGES_WITHOUT_NOTE =
  "The reviewer asked for changes but didn't write down what. Fix whatever you want and send the project again — or ask us and we'll pass it on.";
const REJECTED_WITHOUT_NOTE =
  "Not approved — the reviewer didn't leave a note. You can change whatever you want and send it again, or ask us about it.";

/** Hours arrive as a float from two sources; show one decimal, not 33.33333333. */
function round(hours: number | null | undefined): string {
  return `${Math.round((hours ?? 0) * 10) / 10}h`;
}

/**
 * The hours Ari's reviewer approved for this ship, or `undefined` if the payload
 * carried no figure at all.
 *
 * `approved_hours` is the total for the ship *after* any deflation (Q23) and
 * `approved_minutes` is the same figure in minutes. `undefined` rather than a
 * fallback, deliberately: a reviewer approving zero hours is a real decision
 * and must stay distinguishable from Ari sending nothing, which is either a
 * submission that never went through Ari or a contract violation.
 */
function approvedHoursFrom(review: {
  approved_hours?: number | null;
  approved_minutes?: number | null;
}): number | undefined {
  // `??` rather than `||` at the call sites: automatic Ari decisions arrive
  // with zeroed hours, and `||` would fall through to our own snapshot and pay
  // out on a decision nobody earned hours for.
  return review.approved_hours ??
    (review.approved_minutes != null ? review.approved_minutes / 60 : undefined);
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
        // A second approval arriving for something we have already settled.
        //
        // Two genuinely different things used to land here and be treated as
        // one, and the difference matters to an admin:
        //
        //   * The SAME delivery id again. Already handled above: the receipt
        //     insert returned count 0, so the event is a total no-op before it
        //     reaches this switch. Ari retries deliveries, so this is routine
        //     and must stay completely silent.
        //   * A NEW delivery id for a submission we have already paid out on.
        //     That is Ari approving twice, and this branch used to `return null`
        //     on it -- no audit row, no field change, nothing anywhere. An admin
        //     looking at the project saw a settled project and had no way to
        //     know a decision had arrived and been ignored (OPEN_QUESTIONS Q24).
        //
        // Refusing is still right: credits are the payout, and `hackclub/beest`
        // refuses outright on approved-again. But refusing is not the same as
        // discarding. It is recorded under its own audit action, which puts it in
        // /admin/activity where an admin can find it by action name, by this
        // submission's id, or by the words in the description.
        //
        // Deliberately NOT written to `ariSendError`: that is the maker-facing
        // "Not sent for review" banner, `scripts/sync-ari.ts` retries everything
        // it finds there, and this submission demonstrably *was* sent and decided.
        // Also NOT written to `reviewReason`, which is the note the maker reads
        // (CONTEXT.md R10: never emit a decision a maker cannot act on).
        //
        // Nothing is awarded and nothing is reversed. Idempotency here is not
        // negotiable, and only `review.reverted` / `review.requeued` may ever
        // move an award -- including this one.
        if (submission.creditsAwarded !== null || submission.status === "ACCEPTED") {
          const approvedHours = approvedHoursFrom(event.review);
          console.warn(
            `[ari] approval for already-settled submission ${submission.id} (delivery ${deliveryId}); credits unchanged`,
          );
          await tx.submission.update({
            where: { id: submission.id },
            // The one write. Ari has spoken about this submission again, so the
            // timestamp stops being a lie. No decision, phase, reason or award
            // moves -- the earlier decision stands exactly as it was.
            data: { ariLastSyncAt: new Date() },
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
            },
          };
        }
        if (submission.status !== "SUBMITTED") return null;
        await assertSubmissionCanBeAwarded(tx, submission);

        // Award on the hours the reviewer approved, not on the hours we recorded.
        //
        // `hackatimeHours` is Hackatime's cumulative total snapshotted at submit
        // time, written verbatim (see creditsForHours). It is upstream data, not
        // a judgement -- and it is not what the reviewer decided. Ari's contract
        // carries `approved_hours` for exactly this reconciliation, and its
        // `justification.deflation_reason` exists because reviewers routinely cut
        // an hour count down ("35h to 33h: the last two commits are README
        // edits"). Paying out our own un-deflated number credits effort nobody
        // approved, and then pushes that number to Unified, where claiming more
        // than was approved is a spot-check problem in itself.
        //
        // Deliberately NOT throwing when the two disagree. Throwing here rolls
        // back the delivery receipt, Ari retries on a growing backoff and gives
        // up after four hours -- leaving a project approved in Ari and absent
        // here, with the maker holding no credits and no explanation. Recording
        // the discrepancy instead is the lesser harm, and the maker-facing line
        // makes it visible rather than quietly restating a number (R10).
        const recordedHours = submission.hackatimeHours ?? 0;
        const approvedHours = approvedHoursFrom(event.review);

        // Ari sent no figure at all, on a submission that HAS been through Ari.
        //
        // Falling back to `hackatimeHours` is only sound for a submission that
        // never went to Ari, where our snapshot is the only hours figure anyone
        // has. It is wrong here, because `hackatimeHours` is Hackatime's
        // *cumulative* total across everything this maker has ever built while
        // Ari's is scoped to the ship. On a resubmission the two legitimately
        // diverge and the fallback silently over-pays (Q23, Q27).
        //
        // So this is treated as a contract violation and refused, not guessed
        // at. Ari's docs do not suggest a decided ship arrives without a figure,
        // so this has not been observed -- which is exactly why it is cheap and
        // safe to guard now rather than after the first overpayment.
        //
        // Refused rather than thrown, for the same reason the deflation mismatch
        // above is not thrown: throwing rolls back the delivery receipt, Ari
        // retries on a growing backoff and gives up after four hours, and because
        // the audit write happens after the transaction commits, the throw would
        // leave *zero* trace of anything. This submission stays SUBMITTED, so
        // nothing is stranded and a corrected delivery can still settle it; and
        // `review.reverted` / `review.requeued` remains the only route that moves
        // credits. No award is made, so there is nothing to reverse.
        if (approvedHours == null && submission.ariSubmissionId) {
          console.warn(
            `[ari] approval for ${submission.id} arrived with no approved_hours or approved_minutes; refused (Ari data problem)`,
          );
          await tx.submission.update({
            where: { id: submission.id },
            // Ari has spoken about this submission, so the timestamp stops being
            // a lie. Status stays SUBMITTED and creditsAwarded stays null: no
            // decision is recorded against a decision we refused to act on.
            data: { ariLastSyncAt: new Date() },
          });
          return {
            id: submission.id,
            action: "SUBMISSION_APPROVAL_WITHOUT_HOURS",
            description:
              `Ari approved submission "${submission.title}" but sent no hours figure ` +
              `(neither approved_hours nor approved_minutes), and this submission has ` +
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

        // `??` rather than `||` throughout: a reviewer approving zero hours is a
        // real value, and automatic decisions arrive with zeroed hours. `||`
        // would fall back to our own snapshot and pay out on a decision nobody
        // earned hours for. See approvedHoursFrom.
        const creditedHours = approvedHours ?? recordedHours;
        const credits = creditsForHours(creditedHours);

        const note = event.review.note_to_maker || APPROVED_WITHOUT_NOTE;
        const deflated =
          approvedHours != null && Math.abs(approvedHours - recordedHours) >= 0.05;
        // Deflated with nothing to explain it. #meta has a 100-reply thread on
        // exactly this: blanket 25-90% cuts applied by script with an identical
        // template and no reason, costing makers thousands of credits each.
        //
        // We cannot invent a reason -- a fabricated justification is the same
        // failure wearing a nicer outfit, and CONTEXT.md R10 exists because of
        // it. What we can do is refuse to let it pass as a normal approval: the
        // maker is told plainly that the number moved and why they should ask,
        // and the audit row is tagged so an admin can find it and appeal.
        const unexplainedDeflation =
          deflated && !(event.review.justification?.deflation_reason ?? "").trim();
        const reviewReason = deflated
          ? `${note.slice(0, 1800)}\n\nHours: ${round(approvedHours)} counted (${round(recordedHours)} tracked).${
              unexplainedDeflation
                ? " The reviewer didn't say why, so if that looks wrong, ask us and we'll query it."
                : ""
            }`
          : note.slice(0, 2000);

        await tx.submission.update({ where: { id: submission.id }, data: {
          ...sync, status: "ACCEPTED", creditsAwarded: credits,
          reviewedById: null, reviewedAt: new Date(),
          reviewReason,
          // Null unless Ari sent a figure, so this never becomes a second,
          // competing source of truth for the hours.
          ariApprovedHours: approvedHours ?? null,
          ariPhase: "reviewed", ariDecision: "approved",
        } });
        if (credits > 0) await addCredits({
          userId: submission.userId, amount: credits, type: "EARNED", submissionId: submission.id,
          description: `Credits for accepted submission: ${submission.title}`,
        }, tx);
        return {
          id: submission.id,
          // Deliberately still SUBMISSION_ACCEPTED: the Unified handoff below is
          // gated on this exact string, so a more specific action name would
          // silently stop approved projects from ever reaching Unified. The
          // deflation detail rides in afterValue, where an admin can filter it.
          action: "SUBMISSION_ACCEPTED",
          description: deflated
            ? `Ari approved submission "${submission.title}" with ${round(approvedHours)}h of ${round(recordedHours)}h tracked${unexplainedDeflation ? " and no stated reason" : ""}`
            : `Ari approved submission "${submission.title}"`,
          afterValue: {
            event: event.event,
            ariId: event.id,
            creditsAwarded: credits,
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
          ...sync, status: "REJECTED", reviewedById: null, reviewedAt: new Date(),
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
    // The transaction's own afterValue wins when it carries more: the approval
    // branch puts the deflation reconciliation there, which is the whole reason
    // to record it (see the review.approved case).
    afterValue: "afterValue" in audit ? audit.afterValue : { event: event.event, ariId: event.id },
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
