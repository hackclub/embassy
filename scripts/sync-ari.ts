#!/usr/bin/env bun

import { prisma } from "../lib/prisma";
import { redis } from "../lib/redis";
import { lockSubmissionUser } from "../lib/submission-accounting";
import { getAriClient, isAriEnabled, sendSubmissionToAri } from "../lib/ari";
import { isThesisEnabled } from "../lib/thesis";
import { removeSettledFromThesis, syncThesisForPhase } from "../lib/thesis-sync";
import { awaitingReviewStatuses, isAwaitingReview } from "../lib/submission-status";
import {
  markFraudReviewFromAri,
  shouldMarkFraudReview,
} from "../lib/services/ari-fraud-sync.service";
import { notifyMakerOfFraudReview } from "../lib/services/review-notify.service";

const ariFeatureOn = (process.env.FEATURE_ARI ?? "").trim().toLowerCase() === "true";

if (!ariFeatureOn) {
  console.log("ari sync: FEATURE_ARI off, nothing to do");
  await prisma.$disconnect();
  process.exit(0);
}

const missing = ["ARI_PROGRAM_ID", "ARI_SIGNING_SECRET", "ARI_WEBHOOK_SECRET"].filter(
  (name) => !(process.env[name] ?? "").trim(),
);
if (missing.length > 0 || !isAriEnabled()) {
  console.error(
    `ari sync: FEATURE_ARI is on but ${missing.join(", ") || "the Ari credentials"} ` +
      `not configured. This job exists to correct dropped Ari deliveries; without ` +
      `credentials it can do nothing, so failing instead of reporting green.`,
  );
  await prisma.$disconnect();
  process.exit(1);
}

const client = getAriClient()!;
const batch = 100;

const unsent = await prisma.submission.findMany({
  where: {
    status: "SUBMITTED",
    ariSubmissionId: null,
    teamLeadSubmissionId: null,
    project: { flaggedAt: null },
  },
  select: { id: true, ariSendError: true },
  orderBy: { createdAt: "asc" },
  take: batch,
});

let resent = 0;
let resendFailures = 0;
let neverAttempted = 0;
for (const submission of unsent) {
  try {
    const result = await sendSubmissionToAri(submission.id);
    if (result.ok && result.journalReview) {
      continue;
    } else if (result.ok) {
      resent++;
      if (submission.ariSendError === null || submission.ariSendError === undefined) {
        neverAttempted++;
      }
      console.log(`ari sync: resent ${submission.id} as ${result.ariId}`);
    } else {
      resendFailures++;
      console.error(`ari sync: ${submission.id} still unsent: ${result.error}`);
    }
  } catch (error) {
    resendFailures++;
    console.error(
      `ari sync: resend ${submission.id} failed:`,
      error instanceof Error ? error.message : error,
    );
  }
}
if (neverAttempted > 0) {
  console.log(
    `ari sync: ${neverAttempted} of these had never been sent at all, because Ari was off when they were submitted`,
  );
}

const open = await prisma.submission.findMany({
  where: {
    status: { in: [...awaitingReviewStatuses] },
    ariSubmissionId: { not: null },
  },
  select: {
    id: true,
    title: true,
    status: true,
    ariSubmissionId: true,
    ariPhase: true,
    ariDecision: true,
    creditsAwarded: true,
    thesisSentAt: true,
    thesisError: true,
    thesisRemovedAt: true,
  },
  orderBy: [{ ariLastSyncAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
  take: batch,
});

let updated = 0;
let decided = 0;
let fraudMarked = 0;
let checked = 0;
let awaitingApproval = 0;
let healed = 0;
let checkFailures = 0;
let thesisRetried = 0;
let thesisRemoved = 0;

function openTeammatesOf(leadId: string) {
  return {
    teamLeadSubmissionId: leadId,
    status: { in: [...awaitingReviewStatuses] },
    creditsAwarded: null,
  };
}

async function reopenForResend(
  submissionId: string,
  title: string,
  phase: string,
  reason: string,
): Promise<void> {
  const data = {
    status: "REJECTED" as const,
    reviewedById: null,
    reviewedAt: new Date(),
    reviewReason: reason,
    ariPhase: phase,
    ariSendError: null,
    ariLastSyncAt: new Date(),
  };
  await prisma.$transaction([
    prisma.submission.update({ where: { id: submissionId }, data }),
    prisma.submission.updateMany({ where: openTeammatesOf(submissionId), data }),
  ]);
  healed++;
  console.log(`ari sync: ${submissionId} "${title}" ${phase} in Ari, reopened for resend`);
}
for (const submission of open) {
  checked++;
  if (checked % 10 === 1) console.log(`ari sync: checking ${checked}/${open.length}`);
  try {
    const status = await client.ships.status({ external_id: submission.id });

    const thesisAction = await syncThesisForPhase(submission, status.phase);
    if (thesisAction === "removed") thesisRemoved++;
    if (thesisAction === "retried") thesisRetried++;

    if (shouldMarkFraudReview(status.phase, submission.status, submission.creditsAwarded)) {
      const marked = await markFraudReviewFromAri(submission.id);
      if (marked.length > 0) {
        fraudMarked += marked.length;
        for (const submissionId of marked) await notifyMakerOfFraudReview(submissionId);
        console.log(
          `ari sync: ${submission.id} "${submission.title}" held in Ari fraud review, marked ${marked.length}`,
        );
      }
      continue;
    }

    if (
      (status.phase === "withdrawn" || status.phase === "reverted") &&
      submission.creditsAwarded == null
    ) {
      await reopenForResend(
        submission.id,
        submission.title,
        status.phase,
        status.phase === "withdrawn"
          ? "Withdrawn before review. Send it again when ready."
          : "Removed before review. Send it again when ready.",
      );
      continue;
    }

    const changed = status.phase !== submission.ariPhase;

    const data: Record<string, unknown> = {
      ariPhase: status.phase,
      ariLastSyncAt: new Date(),
    };

    if (status.decision && status.decision !== submission.ariDecision) {
      data.ariDecision = status.decision;
      if (status.decision === "rejected" || status.decision === "changes") {
        const stillOpen = await prisma.$transaction(async (transaction) => {
          const fresh = await transaction.submission.findUnique({
            where: { id: submission.id },
            select: { id: true, userId: true, status: true, creditsAwarded: true },
          });
          if (!fresh) return false;
          if (!isAwaitingReview(fresh.status) || fresh.creditsAwarded != null) return false;
          await lockSubmissionUser(transaction, fresh.userId);
          const locked = await transaction.submission.findUnique({
            where: { id: submission.id },
            select: { status: true, creditsAwarded: true },
          });
          if (!locked || !isAwaitingReview(locked.status) || locked.creditsAwarded != null) {
            return false;
          }
          const decision = {
            status: "REJECTED" as const,
            reviewedById: null,
            reviewedAt: new Date(),
            reviewReason:
              status.decision === "changes"
                ? "The reviewer asked for changes. Fix whatever you want and send the project again, or ask us and we'll pass it on."
                : "Not approved. You can change whatever you want and send it again, or ask us about it.",
            ariDecision: status.decision,
            ariPhase: status.phase,
            ariLastSyncAt: new Date(),
          };
          await transaction.submission.update({ where: { id: submission.id }, data: decision });
          await transaction.submission.updateMany({
            where: openTeammatesOf(submission.id),
            data: decision,
          });
          return true;
        });
        if (stillOpen) decided++;
        else {
          console.log(
            `ari sync: ${submission.id} no longer pending. Webhook already handled it, leaving it alone`,
          );
          continue;
        }
        if (changed) {
          updated++;
          console.log(`ari sync: ${submission.id} ${submission.ariPhase} -> ${status.phase}`);
        }
        console.log(
          `ari sync: ${submission.id} "${submission.title}" rejected by Ari (no webhook arrived)`,
        );
        continue;
      }
      awaitingApproval++;
    }

    await prisma.submission.update({ where: { id: submission.id }, data });
    if (changed) {
      updated++;
      console.log(`ari sync: ${submission.id} ${submission.ariPhase} -> ${status.phase}`);
    }
  } catch (error) {
    const code =
      error instanceof Error && "code" in error ? (error as { code?: unknown }).code : null;
    if ((code === "not_found" || code === "not_queued") && submission.creditsAwarded == null) {
      await reopenForResend(
        submission.id,
        submission.title,
        "withdrawn",
        "Removed before review. Send it again when ready.",
      );
      continue;
    }
    console.error(
      `ari sync: ${submission.id} failed:`,
      error instanceof Error ? error.message : error,
    );
    checkFailures++;
  }
}

thesisRemoved += await removeSettledFromThesis(batch);

if (awaitingApproval > 0) {
  console.warn(
    `ari sync: ${awaitingApproval} ship(s) approved in Ari but not settled here. ` +
      `Check the webhook endpoint is publicly reachable: it carries the credit award.`,
  );
}
if (isThesisEnabled()) {
  console.log(`ari sync: thesis retried ${thesisRetried}, removed ${thesisRemoved}`);
}
console.log(
  `ari sync: resent ${resent}/${unsent.length}, checked ${open.length}, updated ${updated}, marked rejected ${decided}, marked fraud review ${fraudMarked}, reopened ${healed}, failed ${resendFailures + checkFailures}`,
);

const failures = resendFailures + checkFailures;
if (failures > 0) {
  console.error(
    `ari sync: ${failures} item(s) failed this run; exiting non-zero. Per-item reasons are above.`,
  );
  process.exitCode = 1;
}
await prisma.$disconnect();
redis.disconnect();
