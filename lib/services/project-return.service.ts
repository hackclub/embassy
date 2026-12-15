import { randomUUID } from "node:crypto";
import { auditLog } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import {
  changesRequestedData,
  staffReturnAuditAction,
} from "@/lib/projectReturnState";
import { notifyMakerOfReview } from "@/lib/services/review-notify.service";
import {
  sendSubmissionToReview,
  withdrawSubmissionFromReview,
} from "@/lib/review";

export const returnRequestTtlMs = 15 * 60 * 1000;

// once a reviewer has picked a ship up, only staff tools may take it back
const untouchedPhases = ["processing", "review"];

export interface ReturnableSubmission {
  id: string;
  userId: string;
  status: string;
  creditsAwarded: number | null;
  teamLeadSubmissionId: string | null;
  teammateCount: number;
  holdsReview: boolean;
  ariPhase: string | null;
  ariDecision: string | null;
}

export function returnBlocker(submission: ReturnableSubmission): string | null {
  if (submission.status === "DRAFT")
    return "That project isn't submitted, so there is nothing to return.";
  if (
    submission.status !== "SUBMITTED" ||
    (submission.creditsAwarded ?? 0) > 0
  ) {
    return "That ship has already been reviewed, so I can't return it.";
  }
  if (
    submission.ariDecision !== null ||
    (submission.ariPhase !== null &&
      !untouchedPhases.includes(submission.ariPhase))
  ) {
    return "A reviewer has already started on that ship, so ask staff to return it.";
  }
  if (submission.teamLeadSubmissionId || submission.teammateCount > 0) {
    return "That ship is part of a team review, so staff need to split it before it can be returned.";
  }
  return null;
}

export interface PendingReturnRequest {
  id: string;
  requesterSlackId: string;
  requesterUserId: string;
  submissionId: string;
  expiresAt: Date;
  usedAt: Date | null;
}

export interface ReturnDeps {
  findRequest: (id: string) => Promise<PendingReturnRequest | null>;
  claimRequest: (id: string, now: Date) => Promise<boolean>;
  loadSubmission: (id: string) => Promise<ReturnableSubmission | null>;
  withdraw: (submissionId: string) => Promise<void>;
  setChangesRequested: (submissionId: string) => Promise<boolean>;
  resend: (submissionId: string) => Promise<boolean>;
  audit: (input: {
    requesterUserId: string;
    submissionId: string;
  }) => Promise<void>;
  notify: (submissionId: string) => Promise<void>;
}

export const returnDeps: ReturnDeps = {
  findRequest: (id) =>
    prisma.projectReturnRequest.findUnique({
      where: { id },
      select: {
        id: true,
        requesterSlackId: true,
        requesterUserId: true,
        submissionId: true,
        expiresAt: true,
        usedAt: true,
      },
    }),
  // the update only matches an unused, unexpired row, so a double click claims once
  claimRequest: async (id, now) => {
    const claimed = await prisma.projectReturnRequest.updateMany({
      where: { id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    return claimed.count === 1;
  },
  loadSubmission: async (id) => {
    const row = await prisma.submission.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        status: true,
        creditsAwarded: true,
        teamLeadSubmissionId: true,
        ariSubmissionId: true,
        reviewPlatform: true,
        ariPhase: true,
        ariDecision: true,
        _count: { select: { teammates: true } },
      },
    });
    if (!row) return null;
    return {
      id: row.id,
      userId: row.userId,
      status: row.status,
      creditsAwarded: row.creditsAwarded,
      teamLeadSubmissionId: row.teamLeadSubmissionId,
      teammateCount: row._count.teammates,
      holdsReview: Boolean(row.ariSubmissionId || row.reviewPlatform),
      ariPhase: row.ariPhase,
      ariDecision: row.ariDecision,
    };
  },
  withdraw: withdrawSubmissionFromReview,
  setChangesRequested: async (submissionId) => {
    const updated = await prisma.submission.updateMany({
      where: {
        id: submissionId,
        status: "SUBMITTED",
        creditsAwarded: null,
        ariDecision: null,
        OR: [{ ariPhase: null }, { ariPhase: { in: untouchedPhases } }],
      },
      data: changesRequestedData(new Date()),
    });
    return updated.count === 1;
  },
  resend: async (submissionId) =>
    (await sendSubmissionToReview(submissionId)).ok,
  audit: async ({ requesterUserId, submissionId }) => {
    await auditLog({
      entityType: "Submission",
      entityId: submissionId,
      action: staffReturnAuditAction,
      actor: requesterUserId,
      actorType: "ADMIN",
      afterValue: { source: "slack", ariDecision: "changes" },
      description: "Returned to the maker for changes by staff from Slack",
    });
  },
  notify: (submissionId) =>
    notifyMakerOfReview(submissionId, { returnedByStaff: true }),
};

export async function createReturnRequest(input: {
  requesterSlackId: string;
  requesterUserId: string;
  submissionId: string;
  channelId: string;
  now?: Date;
}): Promise<string> {
  const now = input.now ?? new Date();
  const id = randomUUID();
  await prisma.projectReturnRequest.create({
    data: {
      id,
      requesterSlackId: input.requesterSlackId,
      requesterUserId: input.requesterUserId,
      submissionId: input.submissionId,
      channelId: input.channelId,
      expiresAt: new Date(now.getTime() + returnRequestTtlMs),
    },
  });
  return id;
}

export async function recordReturnMessage(
  id: string,
  messageTs: string,
): Promise<void> {
  await prisma.projectReturnRequest.updateMany({
    where: { id },
    data: { messageTs },
  });
}

export async function findReturnMessage(id: string): Promise<{
  channelId: string;
  messageTs: string | null;
  title: string | null;
} | null> {
  const request = await prisma.projectReturnRequest.findUnique({
    where: { id },
    select: { channelId: true, messageTs: true, submissionId: true },
  });
  if (!request) return null;
  const submission = await prisma.submission.findUnique({
    where: { id: request.submissionId },
    select: { title: true, project: { select: { title: true } } },
  });
  return {
    channelId: request.channelId,
    messageTs: request.messageTs,
    title: submission?.project?.title ?? submission?.title ?? null,
  };
}

export type ReturnOutcome =
  | { kind: "returned" }
  | { kind: "cancelled" }
  | { kind: "ignored" }
  | { kind: "expired" }
  | { kind: "used" }
  | { kind: "blocked"; reason: string }
  | { kind: "withdrawFailed" };

export async function cancelReturn(
  input: { requestId: string; clickerSlackId: string; now?: Date },
  deps: ReturnDeps,
): Promise<ReturnOutcome> {
  const request = await deps.findRequest(input.requestId);
  if (!request || request.requesterSlackId !== input.clickerSlackId)
    return { kind: "ignored" };
  const claimed = await deps.claimRequest(request.id, input.now ?? new Date());
  return claimed ? { kind: "cancelled" } : { kind: "used" };
}

export async function confirmReturn(
  input: { requestId: string; clickerSlackId: string; now?: Date },
  deps: ReturnDeps,
): Promise<ReturnOutcome> {
  const now = input.now ?? new Date();
  const request = await deps.findRequest(input.requestId);
  // a click from anyone else must not burn the requester's confirmation
  if (!request || request.requesterSlackId !== input.clickerSlackId)
    return { kind: "ignored" };
  if (request.usedAt) return { kind: "used" };
  if (request.expiresAt.getTime() <= now.getTime()) return { kind: "expired" };
  if (!(await deps.claimRequest(request.id, now))) return { kind: "used" };

  const submission = await deps.loadSubmission(request.submissionId);
  if (!submission)
    return { kind: "blocked", reason: "That submission no longer exists." };
  const blocker = returnBlocker(submission);
  if (blocker) return { kind: "blocked", reason: blocker };

  if (submission.holdsReview) {
    try {
      await deps.withdraw(submission.id);
    } catch {
      return { kind: "withdrawFailed" };
    }
  }
  if (!(await deps.setChangesRequested(submission.id))) {
    // it changed after it left review, so put it back rather than strand it
    if (
      submission.holdsReview &&
      !(await deps.resend(submission.id).catch(() => false))
    ) {
      return {
        kind: "blocked",
        reason:
          "That ship changed while I was returning it and I couldn't put it back in review. Staff need to resend it.",
      };
    }
    return {
      kind: "blocked",
      reason:
        "That ship changed while I was returning it, so nothing was changed.",
    };
  }
  await deps.audit({
    requesterUserId: request.requesterUserId,
    submissionId: submission.id,
  });
  // the claimed request makes this the only send, and a failed DM must not undo the return
  await deps.notify(submission.id).catch(() => undefined);
  return { kind: "returned" };
}
