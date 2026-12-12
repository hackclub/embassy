#!/usr/bin/env bun

import { prisma } from "../lib/prisma";
import { redis } from "../lib/redis";
import { lockSubmissionUser } from "../lib/submission-accounting";
import { sendSubmissionToReview } from "../lib/review";
import { isAriEnabled } from "../lib/ari-client";
import { isThesisEnabled } from "../lib/thesis";
import {
  clientForPlatform,
  isReviewEnabled,
  platformHolding,
  platformLabel,
} from "../lib/review-platform";
import { awaitingReviewStatuses, isAwaitingReview } from "../lib/submission-status";
import {
  markFraudReviewFromAri,
  shouldMarkFraudReview,
} from "../lib/services/ari-fraud-sync.service";
import { notifyMakerOfFraudReview } from "../lib/services/review-notify.service";

const featureOn = (name: string) => (process.env[name] ?? "").trim().toLowerCase() === "true";

if (!featureOn("FEATURE_ARI") && !featureOn("FEATURE_THESIS")) {
  console.log("review sync: no review platform switched on, nothing to do");
  await prisma.$disconnect();
  process.exit(0);
}

const misconfigured = [
  featureOn("FEATURE_THESIS") && !isThesisEnabled() ? "Thesis" : null,
  featureOn("FEATURE_ARI") && !isAriEnabled() ? "Ari" : null,
].filter((name): name is string => name !== null);
if (misconfigured.length > 0 || !isReviewEnabled()) {
  console.error(
    `review sync: ${misconfigured.join(" and ") || "the review platform"} is switched on but its ` +
      `credentials are not configured. This job exists to correct dropped deliveries; without ` +
      `credentials it can do nothing, so failing instead of reporting green.`,
  );
  await prisma.$disconnect();
  process.exit(1);
}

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
    const result = await sendSubmissionToReview(submission.id);
    if (result.ok && result.journalReview) {
      continue;
    } else if (result.ok) {
      resent++;
      if (submission.ariSendError === null || submission.ariSendError === undefined) {
        neverAttempted++;
      }
      console.log(`review sync: resent ${submission.id} as ${result.ariId}`);
    } else {
      resendFailures++;
      console.error(`review sync: ${submission.id} still unsent: ${result.error}`);
    }
  } catch (error) {
    resendFailures++;
    console.error(
      `review sync: resend ${submission.id} failed:`,
      error instanceof Error ? error.message : error,
    );
  }
}
if (neverAttempted > 0) {
  console.log(
    `review sync: ${neverAttempted} of these had never been sent at all, because Ari was off when they were submitted`,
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
    reviewPlatform: true,
    ariPhase: true,
    ariDecision: true,
    creditsAwarded: true,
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
  console.log(`review sync: ${submissionId} "${title}" ${phase} in Ari, reopened for resend`);
}
for (const submission of open) {
  checked++;
  if (checked % 10 === 1) console.log(`review sync: checking ${checked}/${open.length}`);
  try {
    const holder = platformHolding(submission);
    const client = holder ? clientForPlatform(holder) : null;
    if (!holder || !client) {
      console.log(
        `review sync: ${submission.id} is held by ${holder ? platformLabel(holder) : "no platform"}, which is switched off here; skipped`,
      );
      continue;
    }
    const status = await client.ships.status({ external_id: submission.id });

    if (shouldMarkFraudReview(status.phase, submission.status, submission.creditsAwarded)) {
      const marked = await markFraudReviewFromAri(submission.id);
      if (marked.length > 0) {
        fraudMarked += marked.length;
        for (const submissionId of marked) await notifyMakerOfFraudReview(submissionId);
        console.log(
          `review sync: ${submission.id} "${submission.title}" held in Ari fraud review, marked ${marked.length}`,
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
            `review sync: ${submission.id} no longer pending. Webhook already handled it, leaving it alone`,
          );
          continue;
        }
        if (changed) {
          updated++;
          console.log(`review sync: ${submission.id} ${submission.ariPhase} -> ${status.phase}`);
        }
        console.log(
          `review sync: ${submission.id} "${submission.title}" rejected by Ari (no webhook arrived)`,
        );
        continue;
      }
      awaitingApproval++;
    }

    await prisma.submission.update({ where: { id: submission.id }, data });
    if (changed) {
      updated++;
      console.log(`review sync: ${submission.id} ${submission.ariPhase} -> ${status.phase}`);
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
      `review sync: ${submission.id} failed:`,
      error instanceof Error ? error.message : error,
    );
    checkFailures++;
  }
}

if (awaitingApproval > 0) {
  console.warn(
    `review sync: ${awaitingApproval} ship(s) approved in Ari but not settled here. ` +
      `Check the webhook endpoint is publicly reachable: it carries the credit award.`,
  );
}
console.log(
  `review sync: resent ${resent}/${unsent.length}, checked ${open.length}, updated ${updated}, marked rejected ${decided}, marked fraud review ${fraudMarked}, reopened ${healed}, failed ${resendFailures + checkFailures}`,
);

const failures = resendFailures + checkFailures;
if (failures > 0) {
  console.error(
    `review sync: ${failures} item(s) failed this run; exiting non-zero. Per-item reasons are above.`,
  );
  process.exitCode = 1;
}
await prisma.$disconnect();
redis.disconnect();
