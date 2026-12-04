ALTER TABLE "Project"
  ADD COLUMN IF NOT EXISTS "permanentlyRejectedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "permanentlyRejectedReason" TEXT;

ALTER TABLE "Submission"
  ADD COLUMN IF NOT EXISTS "reshipBaselineHours" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "progressAttestedAt" TIMESTAMP(3);
