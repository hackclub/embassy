export const awaitingReviewStatuses = ["SUBMITTED", "FRAUD_REVIEW"] as const;

export function isAwaitingReview(status: string): boolean {
	return (awaitingReviewStatuses as readonly string[]).includes(status);
}

// ari "changes" can be reshipped; a final "rejected" cannot. withdrawn/reverted rows carry no decision.
export function isFinalRejection(
	status: string,
	ariDecision: string | null | undefined
): boolean {
	return status === "REJECTED" && ariDecision === "rejected";
}
