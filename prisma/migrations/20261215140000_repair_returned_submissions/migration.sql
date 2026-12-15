-- the first version of the flow wrote SUBMISSION_RETURNED_TO_DRAFT
UPDATE "Submission"
SET "status" = 'REJECTED',
    "reviewedById" = NULL,
    "reviewedAt" = CURRENT_TIMESTAMP,
    "reviewReason" = 'Staff returned this project so you can edit it and send it again.',
    "ariPhase" = 'reviewed',
    "ariDecision" = 'changes',
    "ariSubmissionId" = NULL,
    "reviewPlatform" = NULL,
    "reviewSequence" = NULL,
    "ariSendError" = NULL,
    "ariLastSyncAt" = CURRENT_TIMESTAMP
WHERE "status" = 'DRAFT'
  AND EXISTS (
    SELECT 1
    FROM "AuditLog"
    WHERE "AuditLog"."entityType" = 'Submission'
      AND "AuditLog"."entityId" = "Submission"."id"
      AND "AuditLog"."action" IN ('SUBMISSION_RETURNED_TO_DRAFT', 'SUBMISSION_RETURNED_BY_STAFF')
  );
