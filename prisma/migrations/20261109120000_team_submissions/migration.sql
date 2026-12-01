-- AlterTable
ALTER TABLE "Submission" ADD COLUMN     "hackatimeWaived" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "teamLeadSubmissionId" TEXT;

-- CreateIndex
CREATE INDEX "Submission_teamLeadSubmissionId_idx" ON "Submission"("teamLeadSubmissionId");

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_teamLeadSubmissionId_fkey" FOREIGN KEY ("teamLeadSubmissionId") REFERENCES "Submission"("id") ON DELETE SET NULL ON UPDATE CASCADE;
