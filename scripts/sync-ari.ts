#!/usr/bin/env bun
// usage: bun run ari:sync   (cron fallback; heals submissions whose
// webhooks were missed. Webhooks remain the real-time path.)

import { prisma } from "../lib/prisma";
import { getAriClient, isAriEnabled, sendSubmissionToAri } from "../lib/ari";

if (!isAriEnabled()) {
  console.log("ari sync: FEATURE_ARI off or credentials missing, nothing to do");
  await prisma.$disconnect();
  process.exit(0);
}

const client = getAriClient()!;
const BATCH = 100;

// 1. Hand-offs that never landed. The maker sees a "Retry sending to Ari"
//    button for these, but they should not depend on them noticing: a
//    submission parked with an error is invisible to a reviewer either way.
const unsent = await prisma.submission.findMany({
  where: { status: "SUBMITTED", ariSubmissionId: null, ariSendError: { not: null } },
  select: { id: true, ariSendError: true },
  orderBy: { createdAt: "asc" },
  take: BATCH,
});

let resent = 0;
for (const s of unsent) {
  try {
    const result = await sendSubmissionToAri(s.id);
    if (result.ok) {
      resent++;
      console.log(`ari sync: resent ${s.id} as ${result.ariId}`);
    } else {
      console.log(`ari sync: ${s.id} still unsent: ${result.error}`);
    }
  } catch (e) {
    console.error(`ari sync: resend ${s.id} failed:`, e instanceof Error ? e.message : e);
  }
}

// 2. Ships already with Ari: reconcile our state with theirs.
//    Least-recently-synced first, so a backlog drains fairly instead of the
//    same arbitrary 100 rows being re-read on every run.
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

// Why this exists at all: the webhook is the fast path, but it only fires for
// decisions Ari pushes to us, and an automated rejection (e.g. "repo could not
// be cloned") arrives as a decided ship without one. Reading only the phase left
// those rows as SUBMITTED forever, so the card kept saying "under review" for a
// ship Ari had already thrown out. Ari's status is authoritative either way, so
// we reconcile from it on a schedule.
let updated = 0;
let decided = 0;
let awaitingApproval = 0;
for (const s of open) {
  try {
    const status = await client.ships.status({ external_id: s.id });
    const changed = status.phase !== s.ariPhase;

    const data: Record<string, unknown> = {
      ariPhase: status.phase,
      ariLastSyncAt: new Date(),
    };

    if (status.decision && status.decision !== s.ariDecision) {
      data.ariDecision = status.decision;
      if (status.decision === "rejected" || status.decision === "changes") {
        // Withholding is the safe direction: it moves no money, and a ship Ari
        // has turned down should stop reading as in review. Matches the note the
        // webhook path writes when Ari sends no note of its own.
        data.status = "REJECTED";
        data.reviewedById = null;
        data.reviewedAt = new Date();
        data.reviewReason = "Not approved. See Ari for details.";
        decided++;
      } else {
        // Never award from a cron script. Credits are paid on the webhook, which
        // has a delivery receipt, a user lock and the accounting guards. If a
        // ship is approved here the webhook is late or lost, and that is worth
        // shouting about rather than papering over.
        awaitingApproval++;
      }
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
    console.error(`ari sync: ${s.id} failed:`, e instanceof Error ? e.message : e);
  }
}

if (awaitingApproval > 0) {
  console.warn(
    `ari sync: ${awaitingApproval} ship(s) approved in Ari but not settled here. ` +
      `Check the webhook endpoint is publicly reachable — it carries the credit award.`,
  );
}
console.log(
  `ari sync: resent ${resent}/${unsent.length}, checked ${open.length}, updated ${updated}, marked rejected ${decided}`,
);
await prisma.$disconnect();
