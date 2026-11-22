#!/usr/bin/env bun

import { prisma } from "../lib/prisma";
import { lockSubmissionUser } from "../lib/submission-accounting";
import { getAriClient, isAriEnabled, sendSubmissionToAri } from "../lib/ari";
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
const BATCH = 100;

const unsent = await prisma.submission.findMany({
  where: {
    status: "SUBMITTED",
    ariSubmissionId: null,
    teamLeadSubmissionId: null,
    project: { flaggedAt: null },
  },
  select: { id: true, ariSendError: true },
  orderBy: { createdAt: "asc" },
  take: BATCH,
});

let resent = 0;
let resendFailures = 0;
let neverAttempted = 0;
for (const s of unsent) {
  try {
    const result = await sendSubmissionToAri(s.id);
    if (result.ok && result.journalReview) {
      continue;
    } else if (result.ok) {
      resent++;
      if (s.ariSendError === null || s.ariSendError === undefined) neverAttempted++;
      console.log(`ari sync: resent ${s.id} as ${result.ariId}`);
    } else {
      resendFailures++;
      console.error(`ari sync: ${s.id} still unsent: ${result.error}`);
    }
  } catch (e) {
    resendFailures++;
    console.error(`ari sync: resend ${s.id} failed:`, e instanceof Error ? e.message : e);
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
  },
  orderBy: [{ ariLastSyncAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
  take: BATCH,
});

let updated = 0;
let decided = 0;
let fraudMarked = 0;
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
  id: string,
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
    prisma.submission.update({ where: { id }, data }),
    prisma.submission.updateMany({ where: openTeammatesOf(id), data }),
  ]);
  healed++;
  console.log(`ari sync: ${id} "${title}" ${phase} in Ari, reopened for resend`);
}
for (const s of open) {
  try {
    const status = await client.ships.status({ external_id: s.id });

    if (shouldMarkFraudReview(status.phase, s.status, s.creditsAwarded)) {
      const marked = await markFraudReviewFromAri(s.id);
      if (marked.length > 0) {
        fraudMarked += marked.length;
        for (const id of marked) await notifyMakerOfFraudReview(id);
        console.log(
          `ari sync: ${s.id} "${s.title}" held in Ari fraud review, marked ${marked.length}`,
        );
      }
      continue;
    }

    if ((status.phase === "withdrawn" || status.phase === "reverted") && s.creditsAwarded == null) {
      await reopenForResend(
        s.id,
        s.title,
        status.phase,
        status.phase === "withdrawn"
          ? "Withdrawn before review. Send it again when ready."
          : "Removed before review. Send it again when ready.",
      );
      continue;
    }

    const changed = status.phase !== s.ariPhase;

    const data: Record<string, unknown> = {
      ariPhase: status.phase,
      ariLastSyncAt: new Date(),
    };

    if (status.decision && status.decision !== s.ariDecision) {
      data.ariDecision = status.decision;
      if (status.decision === "rejected" || status.decision === "changes") {
        const stillOpen = await prisma.$transaction(async (tx) => {
          const fresh = await tx.submission.findUnique({
            where: { id: s.id },
            select: { id: true, userId: true, status: true, creditsAwarded: true },
          });
          if (!fresh) return false;
          if (!isAwaitingReview(fresh.status) || fresh.creditsAwarded != null) return false;
          await lockSubmissionUser(tx, fresh.userId);
          const locked = await tx.submission.findUnique({
            where: { id: s.id },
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
          await tx.submission.update({ where: { id: s.id }, data: decision });
          await tx.submission.updateMany({ where: openTeammatesOf(s.id), data: decision });
          return true;
        });
        if (stillOpen) decided++;
        else {
          console.log(
            `ari sync: ${s.id} no longer pending. Webhook already handled it, leaving it alone`,
          );
          continue;
        }
        if (changed) {
          updated++;
          console.log(`ari sync: ${s.id} ${s.ariPhase} -> ${status.phase}`);
        }
        console.log(`ari sync: ${s.id} "${s.title}" rejected by Ari (no webhook arrived)`);
        continue;
      }
      awaitingApproval++;
    }

    await prisma.submission.update({ where: { id: s.id }, data });
    if (changed) {
      updated++;
      console.log(`ari sync: ${s.id} ${s.ariPhase} -> ${status.phase}`);
    }
  } catch (e) {
    const code = e instanceof Error && "code" in e ? (e as { code?: unknown }).code : null;
    if ((code === "not_found" || code === "not_queued") && s.creditsAwarded == null) {
      await reopenForResend(
        s.id,
        s.title,
        "withdrawn",
        "Removed before review. Send it again when ready.",
      );
      continue;
    }
    console.error(`ari sync: ${s.id} failed:`, e instanceof Error ? e.message : e);
    checkFailures++;
  }
}

if (awaitingApproval > 0) {
  console.warn(
    `ari sync: ${awaitingApproval} ship(s) approved in Ari but not settled here. ` +
      `Check the webhook endpoint is publicly reachable: it carries the credit award.`,
  );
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
