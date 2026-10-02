-- Indexes for hot read paths that had none, plus one that was declared in the
-- Prisma schema but never actually created (see below).
--
-- All of these are additive and IF NOT EXISTS, so this is safe to re-run.

-- DRIFT FIX: prisma/schema.prisma declared @@index([hackatimeSourceUid]) on
-- Submission, but 20260930090000_hackatime_projects_multi dropped the older
-- composite index on that column instead of replacing it. `migrate deploy`
-- only replays existing migrations, so the declared index was never created in
-- any deployed database. lib/submission-accounting.ts filters on exactly this
-- column, and Submission had no index on it.
CREATE INDEX IF NOT EXISTS "Submission_hackatimeSourceUid_idx"
  ON "Submission"("hackatimeSourceUid");

-- assertSubmissionCanBeCreated filters on (userId, status); the existing
-- single-column userId index does not help once status is also in the predicate.
CREATE INDEX IF NOT EXISTS "Submission_userId_status_idx"
  ON "Submission"("userId", "status");

-- The admin users list orders by createdAt with no index, so it sorted the
-- entire table on every page load. `User` had no indexes at all beyond the
-- unique constraints on identity columns.
CREATE INDEX IF NOT EXISTS "User_createdAt_idx" ON "User"("createdAt");

-- The admin overview counts users by role.
CREATE INDEX IF NOT EXISTS "User_role_idx" ON "User"("role");

-- The activity feed orders by createdAt, and lib/services/retention.ts range-
-- deletes on it. Only a composite (entityType, entityId, createdAt) index
-- existed, which cannot serve either.
CREATE INDEX IF NOT EXISTS "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- Project.hackatimeProjects is a String[] queried with `hasSome` on every
-- project create/update (assertHackatimeNamesUnclaimed). Submission's
-- equivalent array column already had a GIN index; this one did not.
CREATE INDEX IF NOT EXISTS "Project_hackatimeProjects_idx"
  ON "Project" USING GIN ("hackatimeProjects");

-- querySecondsByUserDay() groups the whole JournalEntry table by day on every
-- leaderboard view and every raffle draw. JournalEntry had indexes on userId
-- and projectId only, neither of which helps this aggregate.
CREATE INDEX IF NOT EXISTS "JournalEntry_entryDate_idx"
  ON "JournalEntry"("entryDate");
