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

// 2. Ships already with Ari: refresh the phase our webhook may have missed.
//    Least-recently-synced first, so a backlog drains fairly instead of the
//    same arbitrary 100 rows being re-read on every run.
const open = await prisma.submission.findMany({
  where: { status: "SUBMITTED", ariSubmissionId: { not: null } },
  select: { id: true, ariSubmissionId: true, ariPhase: true },
  orderBy: [{ ariLastSyncAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
  take: BATCH,
});

let updated = 0;
for (const s of open) {
  try {
    const status = await client.ships.status({ external_id: s.id });
    const changed = status.phase !== s.ariPhase;
    // Record contact even when nothing moved, so the ordering above can age
    // rows out of the batch.
    await prisma.submission.update({
      where: { id: s.id },
      data: { ariPhase: status.phase, ariLastSyncAt: new Date() },
    });
    if (changed) {
      updated++;
      console.log(`ari sync: ${s.id} ${s.ariPhase} -> ${status.phase}`);
    }
  } catch (e) {
    console.error(`ari sync: ${s.id} failed:`, e instanceof Error ? e.message : e);
  }
}

console.log(`ari sync: resent ${resent}/${unsent.length}, checked ${open.length}, updated ${updated}`);
await prisma.$disconnect();
