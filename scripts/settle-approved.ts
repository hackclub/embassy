#!/usr/bin/env bun

import { prisma } from "../lib/prisma";
import { journalProgramMinutes } from "../lib/ari-journals";
import { getAriClient } from "../lib/ari";
import { isAwaitingReview } from "../lib/submission-status";
import { addCredits } from "../lib/services/credits.service";
import { auditLog } from "../lib/audit";
import { creditsForHours } from "../lib/helpers";
import { getZineBonusEnabled } from "../lib/appSettings";
import {
  assertSubmissionCanBeAwarded,
  lockSubmissionUser,
} from "../lib/submission-accounting";
import {
  approvedHoursFrom,
  deflatedClaimedHours,
  type AriReviewWithSeconds,
} from "../lib/ari-review-fields";
import { capToReshipHours } from "../lib/reship";

const submissionId = process.argv[2];
// ari's status endpoint omits review fields, so valid_zine is passed by hand
const validZine = process.argv.includes("--valid-zine");
if (!submissionId) {
  console.error("usage: bun run settle:approved <submissionId> [--valid-zine]");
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

const journalRow = await prisma.submission.findUnique({
  where: { id: submissionId },
  select: {
    projectId: true,
    hackatimeHours: true,
    journalHours: true,
    journalUrl: true,
    journalMarkdown: true,
    journalFetchedAt: true,
  },
});
const payableProgramHours = journalRow ? journalProgramMinutes(journalRow) / 60 : 0;
const ariReportedHours = approvedHoursFrom(live as unknown as AriReviewWithSeconds, {
  payableProgramHours,
});
const approvedHours = deflatedClaimedHours(
  live as unknown as AriReviewWithSeconds,
  journalRow?.hackatimeHours,
  { payableProgramHours },
);
if (approvedHours == null) {
  console.error(
    "Refusing: Ari approved but sent no hours figure (no approved_hours/approved_minutes). " +
      "This script credits Ari's number, never our tracked Hackatime total, because a total " +
      "that has been through Ari is cumulative rather than per-ship. Escalate to Ari (#hq-ari) " +
      "instead of settling it here.",
  );
  await prisma.$disconnect();
  process.exit(1);
}

const settled = await prisma.$transaction(
  async (tx) => {
    const before = await tx.submission.findUnique({
      where: { id: submissionId },
      select: { id: true, userId: true },
    });
    if (!before) throw new Error("Submission not found.");

    await lockSubmissionUser(tx, before.userId);

    const submission = await tx.submission.findUnique({
      where: { id: submissionId },
    });
    if (!submission) throw new Error("Submission not found.");
    if (submission.creditsAwarded !== null || submission.status === "ACCEPTED") {
      return null;
    }
    if (!isAwaitingReview(submission.status)) {
      throw new Error(`Submission is ${submission.status}, not awaiting review.`);
    }
    await assertSubmissionCanBeAwarded(tx, submission);
    const creditedHours = capToReshipHours(approvedHours, submission);
    const zineBonus = validZine && (await getZineBonusEnabled(tx));
    const credits = creditsForHours(creditedHours, { hasZine: zineBonus });
    await tx.submission.update({
      where: { id: submission.id },
      data: {
        ariSubmissionId: live.id,
        ariLastSyncAt: new Date(),
        status: "ACCEPTED",
        creditsAwarded: credits,
        zineBonus: zineBonus && credits > 0,
        reviewedById: null,
        reviewedAt: new Date(),
        reviewReason: "Shipped! Your project's been approved. Nice one.",
        ariApprovedHours: creditedHours,
        ariReportedHours: ariReportedHours ?? null,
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
