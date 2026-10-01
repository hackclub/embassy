#!/usr/bin/env bun
// usage: bun run ari:sync   (cron fallback for missed webhooks)

import { prisma } from "../lib/prisma";
import { getAriClient, isAriEnabled, sendSubmissionToAri } from "../lib/ari";

if (!isAriEnabled()) {
  console.log("ari sync: FEATURE_ARI off or credentials missing, nothing to do");
  await prisma.$disconnect();
  process.exit(0);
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
        data.status = "REJECTED";
        data.reviewedById = null;
        data.reviewedAt = new Date();
        data.reviewReason = "Something went wrong.";
        decided++;
      } else {
        // Never award credits from cron; webhooks pay.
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
  }
}

if (awaitingApproval > 0) {
  console.warn(
    `ari sync: ${awaitingApproval} ship(s) approved in Ari but not settled here. ` +
      `Check the webhook endpoint is publicly reachable — it carries the credit award.`,
  );
}
console.log(
  `ari sync: resent ${resent}/${unsent.length}, checked ${open.length}, updated ${updated}, marked rejected ${decided}, reopened ${healed}`,
);
await prisma.$disconnect();
