-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "journalCheckpointSeconds" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "journalSourceProject" TEXT,
ADD COLUMN     "journalSourceStartDate" TEXT,
ADD COLUMN     "journalSourceUid" TEXT;

-- AlterTable
ALTER TABLE "Submission" ADD COLUMN     "journalEvidence" JSONB;
