-- AlterTable
ALTER TABLE "Submission" ADD COLUMN "ariHoursJustification" TEXT,
ADD COLUMN "ariDuplicateJustification" TEXT,
ADD COLUMN "ariAgeJustification" TEXT,
ADD COLUMN "ariLapseLinks" TEXT,
ADD COLUMN "ariFraudOutcome" TEXT,
ADD COLUMN "ariFraudReviewTrustScore" DOUBLE PRECISION,
ADD COLUMN "ariFraudNote" TEXT,
ADD COLUMN "ariFraudCreditedHours" DOUBLE PRECISION,
ADD COLUMN "ariFraudClaimedHours" DOUBLE PRECISION;
