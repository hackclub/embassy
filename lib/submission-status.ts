export const awaitingReviewStatuses = ["SUBMITTED", "FRAUD_REVIEW"] as const;

export function isAwaitingReview(status: string): boolean {
	return (awaitingReviewStatuses as readonly string[]).includes(status);
}
