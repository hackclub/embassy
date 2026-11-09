-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "journalUrl" TEXT;

-- AlterTable
ALTER TABLE "Submission" ADD COLUMN     "journalFetchedAt" TIMESTAMP(3),
ADD COLUMN     "journalHours" DOUBLE PRECISION,
ADD COLUMN     "journalMarkdown" TEXT,
ADD COLUMN     "journalUrl" TEXT;
