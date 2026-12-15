import { prisma } from "@/lib/prisma";
import { auditLogSafe } from "@/lib/audit";
import { createLogger } from "@/lib/logger";
import { getBaseUrl } from "@/lib/base-url";
import {
  isSlackEnabled,
  sendFraudReviewDm,
  sendReviewDm,
  sendRevertDm,
} from "@/lib/slack";

const notifyLog = createLogger({ component: "review-notify" });

export async function notifyMakerOfReview(
  submissionId: string,
  options: { returnedByStaff?: boolean } = {},
): Promise<void> {
  if (!isSlackEnabled()) return;

  try {
    const submission = await prisma.submission.findUnique({
      where: { id: submissionId },
      select: {
        id: true,
        title: true,
        status: true,
        ariDecision: true,
        reviewReason: true,
        ariApprovedHours: true,
        hackatimeHours: true,
        project: { select: { permanentlyRejectedAt: true } },
        user: {
          select: {
            slackId: true,
            slackUnreachableAt: true,
            slackUnreachableReason: true,
          },
        },
      },
    });
    if (!submission) return;
    if (submission.status !== "ACCEPTED" && submission.status !== "REJECTED")
      return;

    const slackId = submission.user?.slackId?.trim();
    if (!slackId) {
      notifyLog.info(
        { submissionId },
        "maker has no linked Slack account; review DM not sent",
      );
      return;
    }
    if (submission.user?.slackUnreachableAt) {
      notifyLog.info(
        {
          submissionId,
          reason: submission.user.slackUnreachableReason ?? "unknown",
        },
        "maker is unreachable on Slack; review DM not sent",
      );
      return;
    }

    const result = await sendReviewDm({
      slackId,
      title: submission.title,
      status: submission.status,
      ariDecision: submission.ariDecision,
      note: submission.reviewReason,
      approvedHours: submission.ariApprovedHours,
      recordedHours: submission.hackatimeHours,
      permanentlyRejected:
        submission.status === "REJECTED" && Boolean(submission.project?.permanentlyRejectedAt),
      dashboardUrl: `${getBaseUrl()}/me`,
      returnedByStaff: options.returnedByStaff,
    });

    if (result.ok) {
      notifyLog.info(
        { submissionId, status: submission.status },
        "sent review DM to maker",
      );
      return;
    }

    notifyLog.error(
      { submissionId, status: submission.status, err: result.error },
      "review DM to maker failed",
    );
    await auditLogSafe({
      entityType: "Submission",
      entityId: submission.id,
      action: "SLACK_REVIEW_DM_FAILED",
      actor: "system",
      actorType: "SYSTEM",
      afterValue: { status: submission.status, error: result.error },
      description: `Review notification DM for submission "${submission.title}" could not be sent: ${result.error}`,
    });
  } catch (error) {
    notifyLog.error(
      {
        submissionId,
        err: error instanceof Error ? error.message : String(error),
      },
      "review DM to maker threw",
    );
  }
}

export async function notifyMakerOfRevert(submissionId: string): Promise<void> {
  if (!isSlackEnabled()) return;

  try {
    const submission = await prisma.submission.findUnique({
      where: { id: submissionId },
      select: {
        id: true,
        title: true,
        reviewReason: true,
        user: {
          select: {
            slackId: true,
            slackUnreachableAt: true,
            slackUnreachableReason: true,
          },
        },
      },
    });
    if (!submission) return;

    const slackId = submission.user?.slackId?.trim();
    if (!slackId) {
      notifyLog.info(
        { submissionId },
        "maker has no linked Slack account; revert DM not sent",
      );
      return;
    }
    if (submission.user?.slackUnreachableAt) {
      notifyLog.info(
        {
          submissionId,
          reason: submission.user.slackUnreachableReason ?? "unknown",
        },
        "maker is unreachable on Slack; revert DM not sent",
      );
      return;
    }

    const result = await sendRevertDm({
      slackId,
      title: submission.title,
      reason: submission.reviewReason,
      dashboardUrl: `${getBaseUrl()}/me`,
    });

    if (result.ok) {
      notifyLog.info({ submissionId }, "sent revert DM to maker");
      return;
    }

    notifyLog.error(
      { submissionId, err: result.error },
      "revert DM to maker failed",
    );
    await auditLogSafe({
      entityType: "Submission",
      entityId: submission.id,
      action: "SLACK_REVERT_DM_FAILED",
      actor: "system",
      actorType: "SYSTEM",
      afterValue: { error: result.error },
      description: `Revert notification DM for submission "${submission.title}" could not be sent: ${result.error}`,
    });
  } catch (error) {
    notifyLog.error(
      {
        submissionId,
        err: error instanceof Error ? error.message : String(error),
      },
      "revert DM to maker threw",
    );
  }
}

export async function notifyMakerOfFraudReview(submissionId: string): Promise<void> {
  if (!isSlackEnabled()) return;

  try {
    const submission = await prisma.submission.findUnique({
      where: { id: submissionId },
      select: {
        id: true,
        title: true,
        project: { select: { title: true } },
        user: {
          select: {
            slackId: true,
            slackUnreachableAt: true,
            slackUnreachableReason: true,
          },
        },
      },
    });
    if (!submission) return;

    const title = submission.project?.title ?? submission.title;

    const slackId = submission.user?.slackId?.trim();
    if (!slackId) {
      notifyLog.info(
        { submissionId },
        "maker has no linked Slack account; fraud review DM not sent",
      );
      return;
    }
    if (submission.user?.slackUnreachableAt) {
      notifyLog.info(
        {
          submissionId,
          reason: submission.user.slackUnreachableReason ?? "unknown",
        },
        "maker is unreachable on Slack; fraud review DM not sent",
      );
      return;
    }

    const result = await sendFraudReviewDm({
      slackId,
      title,
      shopUrl: `${getBaseUrl()}/me/shop`,
    });

    if (result.ok) {
      notifyLog.info({ submissionId }, "sent fraud review DM to maker");
      return;
    }

    notifyLog.error(
      { submissionId, err: result.error },
      "fraud review DM to maker failed",
    );
    await auditLogSafe({
      entityType: "Submission",
      entityId: submission.id,
      action: "SLACK_FRAUD_REVIEW_DM_FAILED",
      actor: "system",
      actorType: "SYSTEM",
      afterValue: { error: result.error },
      description: `Fraud review notification DM for submission "${title}" could not be sent: ${result.error}`,
    });
  } catch (error) {
    notifyLog.error(
      {
        submissionId,
        err: error instanceof Error ? error.message : String(error),
      },
      "fraud review DM to maker threw",
    );
  }
}
