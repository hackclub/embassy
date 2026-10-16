import { prisma } from "@/lib/prisma";
import { auditLogSafe } from "@/lib/audit";
import { createLogger } from "@/lib/logger";
import { getBaseUrl } from "@/lib/base-url";
import { isSlackEnabled, sendReviewDm } from "@/lib/slack";

const notifyLog = createLogger({ component: "review-notify" });

/**
 * DMs the maker when their submission has a review outcome.
 *
 * Best-effort on purpose. It is called after the review itself has committed,
 * and it never throws: a Slack outage must not turn an applied decision into a
 * failed one, nor make Ari retry a delivery that already settled. A failed send
 * is logged and audited so it can be chased up, but the review stands.
 */
export async function notifyMakerOfReview(submissionId: string): Promise<void> {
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
        user: { select: { slackId: true } },
      },
    });
    if (!submission) return;
    if (submission.status !== "ACCEPTED" && submission.status !== "REJECTED") return;

    const slackId = submission.user?.slackId?.trim();
    if (!slackId) {
      notifyLog.info(
        { submissionId },
        "maker has no linked Slack account; review DM not sent",
      );
      return;
    }

    const result = await sendReviewDm({
      slackId,
      title: submission.title,
      status: submission.status,
      ariDecision: submission.ariDecision,
      note: submission.reviewReason,
      dashboardUrl: `${getBaseUrl()}/me`,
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
      { submissionId, err: error instanceof Error ? error.message : String(error) },
      "review DM to maker threw",
    );
  }
}
