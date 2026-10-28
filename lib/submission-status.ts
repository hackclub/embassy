export const awaitingReviewStatuses = ["SUBMITTED", "FRAUD_REVIEW"] as const;

export const fraudReviewHoldMessage =
  "A project on your account is in fraud review, so new submissions are paused until it clears. If you think this is a mistake, reply to the review message.";

export function isAwaitingReview(status: string): boolean {
	return (awaitingReviewStatuses as readonly string[]).includes(status);
}
