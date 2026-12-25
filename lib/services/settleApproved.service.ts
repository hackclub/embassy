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
import { unmarkedZineNote, zineBonusFor, zineLeftUnmarked } from "@/lib/zineBonus";
import logger from "@/lib/logger";
import {
  HoursHeldError,
  lockSubmissionUser,
  SubmissionHeldError,
} from "@/lib/submission-accounting";
import {
  approvedHoursFrom,
  deflatedClaimedHours,
  type AriReviewWithSeconds,
} from "@/lib/ari-review-fields";
import { capToReshipHours } from "@/lib/reship";
import { awardHourLimit, changedQuestionHold, recordHoursHold } from "@/lib/reshipCap";
import { readHoursHold } from "@/lib/hoursHold";
import { publishShipLinks } from "@/lib/shipLinks";
import type { UnifiedPushResult } from "@/lib/unified";

const paidMeanwhile = "Another ship was paid in the meantime. Check the new number.";

export class SettleApprovedError extends Error {}

export interface SettleApprovedInput {
  submissionId: string;
  validZine: boolean;
  allowDoubleDipReinstate: boolean;
  // an admin's own number for a held ship
  confirmedHours?: number;
  // the admin was told that number is above what the review approved
  confirmedAbove?: boolean;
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

async function platformApproval(
  input: SettleApprovedInput,
  holder:
    | (Parameters<typeof platformHolding>[0] & { teamLeadSubmissionId: string | null })
    | null,
) {
  const { submissionId, allowDoubleDipReinstate } = input;
  // a teammate's row has no ship of its own there, the lead's review covers it
  const leadId = input.confirmedHours === undefined ? null : holder?.teamLeadSubmissionId;
  const reviewed = leadId
    ? await prisma.submission.findUnique({
        where: { id: leadId },
        select: { reviewPlatform: true, ariSubmissionId: true },
      })
    : holder;
  const platform = (reviewed ? platformHolding(reviewed) : null) ?? platformForNewShip();
  const client = platform ? clientForPlatform(platform) : null;
  if (!client || !platform) {
    throw new SettleApprovedError("The review platform holding this ship is not configured.");
  }
  const label = platformLabel(platform);

  const live = await client.ships.status({ external_id: leadId ?? submissionId });
  const decision = (live as unknown as Record<string, unknown>).decision;
  if (live.phase !== "reviewed" || decision !== "approved") {
    throw new SettleApprovedError(
      `Refusing: ${label} reports phase=${live.phase} decision=${String(decision)} (need reviewed/approved).`,
    );
  }

  if (leadId) {
    return {
      label,
      approvedHours: undefined,
      reportedHours: null,
      live: { reviewPlatform: platform, ariLastSyncAt: new Date() },
    };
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
  if (approvedHours == null && input.confirmedHours === undefined) {
    throw new SettleApprovedError(
      `Refusing: ${label} approved but sent no hours figure (no approved_hours/approved_minutes). ` +
        `This script credits ${label}'s number, never our tracked Hackatime total, because a total ` +
        `that has been through review is cumulative rather than per-ship. Escalate to ${label} ` +
        "instead of settling it here.",
    );
  }
  return {
    label,
    approvedHours: approvedHours ?? undefined,
    reportedHours: ariReportedHours ?? null,
    live: { ariSubmissionId: live.id, reviewPlatform: platform, ariLastSyncAt: new Date() },
  };
}

export async function settleApproved(
  input: SettleApprovedInput,
): Promise<SettleApprovedResult> {
  const { submissionId, validZine, allowDoubleDipReinstate, actor } = input;
  const { confirmedHours } = input;
  const holder = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: {
      reviewPlatform: true,
      ariSubmissionId: true,
      hoursHold: true,
      teamLeadSubmissionId: true,
    },
  });
  // our own journal review already approved this one, so no platform has a decision to read
  const inJournalReview =
    confirmedHours !== undefined &&
    readHoursHold(holder?.hoursHold)?.source === "journalReview";
  const approval = inJournalReview ? null : await platformApproval(input, holder);
  const label = approval?.label ?? "Journal review";
  const approvedHours = confirmedHours ?? approval?.approvedHours;
  if (approvedHours === undefined) throw new SettleApprovedError("No approved hours to settle.");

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
      let hourLimit: number | null;
      let oldNumber = false;
      try {
        hourLimit = await awardHourLimit(tx, submission, {
          // a reinstated ship goes back to the hours it was already paid
          hoursConfirmed: confirmedHours !== undefined || reinstating,
          approvedHours: approval?.approvedHours,
          reportedHours: approval?.reportedHours ?? undefined,
        });
        const changed =
          confirmedHours === undefined ? null : await changedQuestionHold(tx, submission);
        if (changed) {
          oldNumber = true;
          throw new HoursHeldError(changed);
        }
      } catch (error) {
        if (!(error instanceof SubmissionHeldError)) throw error;
        await recordHoursHold(
          tx,
          submission.id,
          error,
          inJournalReview ? "journalReview" : "platform",
          validZine,
        );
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
        return { heldReason: oldNumber ? paidMeanwhile : error.message };
      }
      const reviewedHours = readHoursHold(submission.hoursHold)?.approvedHours;
      const aboveReview =
        confirmedHours !== undefined &&
        reviewedHours !== undefined &&
        confirmedHours > reviewedHours
          ? reviewedHours
          : null;
      if (aboveReview !== null && !input.confirmedAbove) {
        throw new SettleApprovedError(
          `The review approved ${aboveReview}h. Tick the box to pay ${confirmedHours}h anyway.`,
        );
      }
      const creditedHours = capToReshipHours(approvedHours, hourLimit);
      const zineBonus = await zineBonusFor(tx, validZine, submission.projectId);
      const credits = creditsForHours(creditedHours, { hasZine: zineBonus });
      await tx.submission.update({
        where: { id: submission.id },
        data: {
          ...(approval?.live ?? {}),
          status: "ACCEPTED",
          creditsAwarded: credits,
          zineBonus: zineBonus && credits > 0,
          reviewedById: null,
          reviewedAt: new Date(),
          reviewReason: "Shipped! Your project's been approved. Nice one.",
          ariApprovedHours: creditedHours,
          ariReportedHours: approval?.reportedHours ?? submission.ariReportedHours ?? null,
          ariPhase: "reviewed",
          ariDecision: "approved",
          ...(reinstating ? { unifiedError: null } : {}),
        },
      });
      await publishShipLinks(tx, submission);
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
      const zineUnmarked =
        credits > 0 && (await zineLeftUnmarked(tx, validZine, submission.projectId));
      return { id: submission.id, title: submission.title, credits, aboveReview, zineUnmarked };
    },
    { isolationLevel: "ReadCommitted" },
  );

  if (!settled) return { already: true };
  if ("heldReason" in settled) {
    throw new SettleApprovedError(
      `Held: ${settled.heldReason} Nothing was credited or pushed.`,
    );
  }

  const { aboveReview, zineUnmarked, ...paid } = settled;
  if (zineUnmarked) {
    logger.warn(
      { submissionId: settled.id },
      "project has a zine that was not marked as valid; paid the base rate",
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
        ariId: approval?.live.ariSubmissionId ?? null,
        via: confirmedHours === undefined ? "settle:approved" : "heldShip",
        ...(confirmedHours === undefined ? {} : { confirmedHours, credits: settled.credits }),
        ...(aboveReview === null ? {} : { aboveReviewedHours: aboveReview }),
      },
      description:
        (confirmedHours === undefined
          ? `${label} approved submission "${settled.title}"`
          : `Paid held submission "${settled.title}" with ${confirmedHours}h confirmed by an admin${aboveReview === null ? "" : `, above the ${aboveReview}h the review approved`}`) +
        (zineUnmarked ? `. ${unmarkedZineNote}` : ""),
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
  return { already: false, ...paid, unified };
}
