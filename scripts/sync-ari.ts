#!/usr/bin/env bun
// usage: bun run ari:sync   (cron fallback for missed webhooks)

import { prisma } from "../lib/prisma";
import { lockSubmissionUser } from "../lib/submission-accounting";
import { getAriClient, isAriEnabled, sendSubmissionToAri } from "../lib/ari";

const ariFeatureOn = (process.env.FEATURE_ARI ?? "").trim().toLowerCase() === "true";

if (!ariFeatureOn) {
  console.log("ari sync: FEATURE_ARI off, nothing to do");
  await prisma.$disconnect();
  process.exit(0);
}

// Fail fast on a half-configured Ari. isAriEnabled() collapses "the flag is
// off" and "the flag is on but the credentials are missing" into a single
// false, and the old code exited 0 on both — so a missing ARI_PROGRAM_ID made
// this hourly fallback report green while correcting nothing, which is the one
// thing it exists to prevent. Names only; no secret value is ever printed.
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
  where: { status: "SUBMITTED", ariSubmissionId: null, ariSendError: { not: null } },
  select: { id: true, ariSendError: true },
  orderBy: { createdAt: "asc" },
  take: BATCH,
});

let resent = 0;
// Anything in `unsent` that does not come back ok leaves the ship uncorrected,
// so resent !== unsent.length is a real failure, not an informational count.
let resendFailures = 0;
for (const s of unsent) {
  try {
    const result = await sendSubmissionToAri(s.id);
    if (result.ok) {
      resent++;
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

const open = await prisma.submission.findMany({
  where: { status: "SUBMITTED", ariSubmissionId: { not: null } },
  select: {
    id: true,
    title: true,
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
let awaitingApproval = 0;
let healed = 0;
// Status checks that ended in neither a correction nor a benign race: the ship
// stays stale in our database and only a human (or the next run) can fix it.
let checkFailures = 0;

async function reopenForResend(
  id: string,
  title: string,
  phase: string,
  reason: string,
): Promise<void> {
  await prisma.submission.update({
    where: { id },
    data: {
      status: "REJECTED",
      reviewedById: null,
      reviewedAt: new Date(),
      reviewReason: reason,
      ariPhase: phase,
      ariSendError: null,
      ariLastSyncAt: new Date(),
    },
  });
  healed++;
  console.log(`ari sync: ${id} "${title}" ${phase} in Ari, reopened for resend`);
}
for (const s of open) {
  try {
    const status = await client.ships.status({ external_id: s.id });

    if ((status.phase === "withdrawn" || status.phase === "reverted") && s.creditsAwarded == null) {
      await reopenForResend(
        s.id,
        s.title,
        status.phase,
        status.phase === "withdrawn"
          ? "Withdrawn before review — send it again when ready."
          : "Removed before review — send it again when ready.",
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
        // Re-check under the user lock: `open` was read unlocked, so a webhook can
        // approve and award in between and this unconditional REJECTED would land
        // on a credited submission with no reversal path.
        const stillOpen = await prisma.$transaction(async (tx) => {
          const fresh = await tx.submission.findUnique({
            where: { id: s.id },
            select: { id: true, userId: true, status: true, creditsAwarded: true },
          });
          if (!fresh) return false;
          if (fresh.status !== "SUBMITTED" || fresh.creditsAwarded != null) return false;
          await lockSubmissionUser(tx, fresh.userId);
          const locked = await tx.submission.findUnique({
            where: { id: s.id },
            select: { status: true, creditsAwarded: true },
          });
          if (!locked || locked.status !== "SUBMITTED" || locked.creditsAwarded != null) {
            return false;
          }
          await tx.submission.update({
            where: { id: s.id },
            data: {
              status: "REJECTED",
              reviewedById: null,
              reviewedAt: new Date(),
              reviewReason: "Something went wrong.",
              ariDecision: status.decision,
              ariPhase: status.phase,
              ariLastSyncAt: new Date(),
            },
          });
          return true;
        });
        if (stillOpen) decided++;
        else {
          console.log(
            `ari sync: ${s.id} no longer pending — webhook already handled it, leaving it alone`,
          );
          continue;
        }
        // The rejection was written above; skip the generic update.
        if (changed) {
          updated++;
          console.log(`ari sync: ${s.id} ${s.ariPhase} -> ${status.phase}`);
        }
        console.log(`ari sync: ${s.id} "${s.title}" rejected by Ari (no webhook arrived)`);
        continue;
      }
      // Never award credits from cron; webhooks pay.
      awaitingApproval++;
    }

    await prisma.submission.update({ where: { id: s.id }, data });
    if (changed) {
      updated++;
      console.log(`ari sync: ${s.id} ${s.ariPhase} -> ${status.phase}`);
    }
    if (data.status === "REJECTED") {
      console.log(`ari sync: ${s.id} "${s.title}" rejected by Ari (no webhook arrived)`);
    }
  } catch (e) {
    const code = e instanceof Error && "code" in e ? (e as { code?: unknown }).code : null;
    if ((code === "not_found" || code === "not_queued") && s.creditsAwarded == null) {
      await reopenForResend(
        s.id,
        s.title,
        "withdrawn",
        "Removed before review — send it again when ready.",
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
      `Check the webhook endpoint is publicly reachable — it carries the credit award.`,
  );
}
console.log(
  `ari sync: resent ${resent}/${unsent.length}, checked ${open.length}, updated ${updated}, marked rejected ${decided}, reopened ${healed}, failed ${resendFailures + checkFailures}`,
);

// Non-zero when anything stayed uncorrected: a green run that silently fixed
// nothing is the failure this fallback exists to catch.
const failures = resendFailures + checkFailures;
if (failures > 0) {
  console.error(
    `ari sync: ${failures} item(s) failed this run; exiting non-zero. Per-item reasons are above.`,
  );
  process.exitCode = 1;
}
await prisma.$disconnect();
