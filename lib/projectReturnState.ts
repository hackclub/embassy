export const staffReturnAuditAction = "SUBMISSION_RETURNED_BY_STAFF";
export const staffReturnNote =
  "Staff returned this project so you can edit it and send it again.";

// the same state a reviewer's changes decision leaves, minus the links to the old ship
// so the resubmit goes out as a fresh one
export function changesRequestedData(now: Date) {
  return {
    status: "REJECTED" as const,
    reviewedById: null,
    reviewedAt: now,
    reviewReason: staffReturnNote,
    ariPhase: "reviewed",
    ariDecision: "changes",
    ariSubmissionId: null,
    reviewPlatform: null,
    reviewSequence: null,
    ariSendError: null,
    ariLastSyncAt: now,
  };
}
