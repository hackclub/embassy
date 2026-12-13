CREATE INDEX "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt");

CREATE INDEX "Submission_status_updatedAt_idx" ON "Submission"("status", "updatedAt");
