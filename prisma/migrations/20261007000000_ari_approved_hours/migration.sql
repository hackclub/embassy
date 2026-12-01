-- Reconciles the schema with migrations that had already run.
--
-- `ariApprovedHours` records what Ari's reviewer actually approved, which is not
-- always what Hackatime's cumulative total said at submit time. Awards now pay
-- out on this figure rather than on our own snapshot -- see
-- app/api/webhooks/ari/route.ts. Nullable on purpose: deliveries predating this
-- and approvals that arrive without a figure leave it null and callers fall back
-- to hackatimeHours.
--
-- The index rename is a name-only correction. An earlier migration created
-- `Submission_hackatimeSourceUid_hackatimeSourceProjects_idx` and a later one
-- replaced the compound btree with a GIN index on hackatimeSourceProjects, but
-- the GIN index kept the old name, so Prisma saw the GIN index as undeclared.
ALTER TABLE "Submission" ADD COLUMN     "ariApprovedHours" DOUBLE PRECISION;

ALTER INDEX "Submission_hackatimeSourceUid_hackatimeSourceProjects_idx" RENAME TO "Submission_hackatimeSourceProjects_idx";