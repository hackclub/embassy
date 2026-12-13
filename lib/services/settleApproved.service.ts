import { prisma } from "@/lib/prisma";
import { journalProgramMinutes } from "@/lib/ari-journals";
import {
  clientForPlatform,
  platformForNewShip,
  platformHolding,
  platformLabel,
} from "@/lib/review-platform";
import { isAwaitingReview } from "@/lib/submission-status";
import { addCredits } from "@/lib/services/credits.service";
import { auditLog } from "@/lib/audit";
import { creditsForHours } from "@/lib/helpers";
import { getZineBonusEnabled } from "@/lib/appSettings";
import {
  assertSubmissionCanBeAwarded,
  lockSubmissionUser,
  SubmissionHeldError,
} from "@/lib/submission-accounting";
import {
  approvedHoursFrom,
  deflatedClaimedHours,
  type AriReviewWithSeconds,
} from "@/lib/ari-review-fields";
import { capToReshipHours } from "@/lib/reship";
import type { UnifiedPushResult } from "@/lib/unified";

export class SettleApprovedError extends Error {}

export interface SettleApprovedInput {
  submissionId: string;
  validZine: boolean;
  allowDoubleDipReinstate: boolean;
  actor: { id: string; actorType: "SYSTEM" | "ADMIN" };
}

export type SettleApprovedResult =
  | { already: true }
  | {
      already: false;
      id: string;
      title: string;
      credits: number;
      unified: UnifiedPushResult;
    };

export const doubleDipReasonPrefix = "Double-dip:";

export function isDoubleDipRejection(submission: {
  status: string;
  creditsAwarded: number | null;
  reviewReason: string | null;
}): boolean {
  return (
    submission.status === "REJECTED" &&
    submission.creditsAwarded === null &&
    Boolean(submission.reviewReason?.startsWith(doubleDipReasonPrefix))
  );
}

export async function settleApproved(
  input: SettleApprovedInput,
): Promise<SettleApprovedResult> {
  const { submissionId, validZine, allowDoubleDipReinstate, actor } = input;
  const holder = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: { reviewPlatform: true, ariSubmissionId: true },
  });
  const platform = (holder ? platformHolding(holder) : null) ?? platformForNewShip();
  const client = platform ? clientForPlatform(platform) : null;
  if (!client || !platform) {
    throw new SettleApprovedError("The review platform holding this ship is not configured.");
  }
  const label = platformLabel(platform);

  const live = await client.ships.status({ external_id: submissionId });
  const decision = (live as unknown as Record<string, unknown>).decision;
  if (live.phase !== "reviewed" || decision !== "approved") {
    throw new SettleApprovedError(
      `Refusing: ${label} reports phase=${live.phase} decision=${String(decision)} (need reviewed/approved).`,
    );
  }

  const journalRow = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: {
      projectId: true,
      hackatimeHours: true,
      ariApprovedHours: true,
      journalHours: true,
      journalUrl: true,
      journalMarkdown: true,
      journalFetchedAt: true,
    },
  });
  const payableProgramHours = journalRow
    ? journalProgramMinutes(journalRow) / 60
    : 0;
  const ariReportedHours = approvedHoursFrom(
    live as unknown as AriReviewWithSeconds,
    {
      payableProgramHours,
    },
  );
  const liveHours = deflatedClaimedHours(
    live as unknown as AriReviewWithSeconds,
    journalRow?.hackatimeHours,
    { payableProgramHours },
  );
  // review status omits review fields; a reinstated rejection keeps the hours ari sent when it approved
  const approvedHours =
    liveHours ?? (allowDoubleDipReinstate ? (journalRow?.ariApprovedHours ?? null) : null);
  if (approvedHours == null) {
    throw new SettleApprovedError(
      `Refusing: ${label} approved but sent no hours figure (no approved_hours/approved_minutes). ` +
        `This script credits ${label}'s number, never our tracked Hackatime total, because a total ` +
        `that has been through review is cumulative rather than per-ship. Escalate to ${label} ` +
        "instead of settling it here.",
    );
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
      const reinstating =
        allowDoubleDipReinstate && isDoubleDipRejection(submission);
      if (
        !reinstating &&
        (submission.creditsAwarded !== null || submission.status === "ACCEPTED")
      ) {
        return null;
      }
      if (!reinstating && !isAwaitingReview(submission.status)) {
        throw new Error(
          `Submission is ${submission.status}, not awaiting review.`,
        );
      }
      try {
        await assertSubmissionCanBeAwarded(tx, submission);
      } catch (error) {
        if (!(error instanceof SubmissionHeldError)) throw error;
        await auditLog(
          {
            entityType: "Submission",
            entityId: submission.id,
            action: "SUBMISSION_APPROVAL_HELD",
            actor: actor.id,
            actorType: actor.actorType,
            beforeValue: { status: submission.status },
            afterValue: { status: submission.status, reason: error.message, via: "settle:approved" },
            description: `Settling submission "${submission.title}" was held: ${error.message}`,
          },
          tx,
        );
        return { heldReason: error.message };
      }
      const creditedHours = capToReshipHours(approvedHours, submission);
      const zineBonus = validZine && (await getZineBonusEnabled(tx));
      const credits = creditsForHours(creditedHours, { hasZine: zineBonus });
      await tx.submission.update({
        where: { id: submission.id },
        data: {
          ariSubmissionId: live.id,
          reviewPlatform: platform,
          ariLastSyncAt: new Date(),
          status: "ACCEPTED",
          creditsAwarded: credits,
          zineBonus: zineBonus && credits > 0,
          reviewedById: null,
          reviewedAt: new Date(),
          reviewReason: "Shipped! Your project's been approved. Nice one.",
          ariApprovedHours: creditedHours,
          ariReportedHours: ariReportedHours ?? submission.ariReportedHours ?? null,
          ariPhase: "reviewed",
          ariDecision: "approved",
          ...(reinstating ? { unifiedError: null } : {}),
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

  if (!settled) return { already: true };
  if ("heldReason" in settled) {
    throw new SettleApprovedError(
      `Held: ${settled.heldReason} Nothing was credited or pushed.`,
    );
  }

  try {
    await auditLog({
      entityType: "Submission",
      entityId: settled.id,
      action: "SUBMISSION_ACCEPTED",
      actor: actor.id,
      actorType: actor.actorType,
      afterValue: {
        event: "review.approved",
        ariId: live.id,
        via: "settle:approved",
      },
      description: `${label} approved submission "${settled.title}"`,
    });
  } catch (error) {
    console.warn(
      "auditLog unavailable in script context:",
      error instanceof Error ? error.message.slice(0, 120) : error,
    );
  }
  const { pushFinalSubmission } = await import("@/lib/unified");
  const unified = await pushFinalSubmission(settled.id).catch((error) => ({
    ok: false as const,
    error: error instanceof Error ? error.message : String(error),
  }));
  return { already: false, ...settled, unified };
}
