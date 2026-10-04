#!/usr/bin/env bun
// usage: bun run settle:approved <submissionId>
// Settles an Ari-approved ship like the webhook's review.approved branch.
// Refuses unless Ari reports reviewed+approved.

import { prisma } from "../lib/prisma";
import { getAriClient } from "../lib/ari";
import { addCredits } from "../lib/services/credits.service";
import { auditLog } from "../lib/audit";
import { creditsForHours } from "../lib/helpers";
import {
  assertSubmissionCanBeAwarded,
  lockSubmissionUser,
} from "../lib/submission-accounting";

const submissionId = process.argv[2];
if (!submissionId) {
  console.error("usage: bun run settle:approved <submissionId>");
  process.exit(1);
}

const client = getAriClient();
if (!client) {
  console.error("Ari is not configured.");
  process.exit(1);
}

const live = await client.ships.status({ external_id: submissionId });
const decision = (live as unknown as Record<string, unknown>).decision;
if (live.phase !== "reviewed" || decision !== "approved") {
  console.error(
    `Refusing: Ari reports phase=${live.phase} decision=${String(decision)} (need reviewed/approved).`,
  );
  await prisma.$disconnect();
  process.exit(1);
}

const settled = await prisma.$transaction(
  async (tx) => {
    // Read once only to learn which user row to lock.
    const before = await tx.submission.findUnique({
      where: { id: submissionId },
      select: { id: true, userId: true },
    });
    if (!before) throw new Error("Submission not found.");

    // Lock FIRST, then re-read. An idempotency check on an unlocked read lets a
    // webhook award in between, so this would write a second EARNED ledger entry
    // on a stale row. assertSubmissionCanBeAwarded cannot catch it: it excludes
    // this submission's own id from the overlap test.
    await lockSubmissionUser(tx, before.userId);

    const submission = await tx.submission.findUnique({
      where: { id: submissionId },
    });
    if (!submission) throw new Error("Submission not found.");
    if (submission.creditsAwarded !== null || submission.status === "ACCEPTED") {
      return null;
    }
    if (submission.status !== "SUBMITTED") {
      throw new Error(`Submission is ${submission.status}, not SUBMITTED.`);
    }
    await assertSubmissionCanBeAwarded(tx, submission);
    const credits = creditsForHours(submission.hackatimeHours ?? 0);
    await tx.submission.update({
      where: { id: submission.id },
      data: {
        ariSubmissionId: live.id,
        ariLastSyncAt: new Date(),
        status: "ACCEPTED",
        creditsAwarded: credits,
        reviewedById: null,
        reviewedAt: new Date(),
        // Credit the humans, not the platform. Ari is where the decision was
        // recorded; the people of the YSWS org made the call. Matches
        // APPROVED_WITHOUT_NOTE in app/api/webhooks/ari/route.ts, which this
        // script duplicates rather than shares -- it runs outside a request, so
        // it cannot import from a "use server" module.
        reviewReason: "Shipped! Your project's been approved. Nice one.",
        ariPhase: "reviewed",
        ariDecision: "approved",
      },
    });
    if (credits > 0) {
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
    return { id: submission.id, title: submission.title, credits };
  },
  { isolationLevel: "ReadCommitted" },
);

if (!settled) {
  console.log(JSON.stringify({ ok: true, already: true }));
} else {
  try {
    await auditLog({
      entityType: "Submission",
      entityId: settled.id,
      action: "SUBMISSION_ACCEPTED",
      actor: "ari",
      actorType: "SYSTEM",
      afterValue: { event: "review.approved", ariId: live.id, via: "settle:approved" },
      description: `Ari approved submission "${settled.title}"`,
    });
  } catch (e) {
    // Request-scoped audit context is unavailable in scripts; settlement stands.
    console.warn("auditLog unavailable in script context:", e instanceof Error ? e.message.slice(0, 120) : e);
  }
  const { pushFinalSubmission } = await import("../lib/unified");
  const unified = await pushFinalSubmission(settled.id).catch((e) => ({
    ok: false as const,
    error: e instanceof Error ? e.message : String(e),
  }));
  console.log(JSON.stringify({ ok: true, ...settled, unified }));
}
await prisma.$disconnect();
