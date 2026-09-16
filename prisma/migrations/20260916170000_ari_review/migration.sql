ALTER TABLE "Submission" ADD COLUMN "ariSubmissionId" TEXT;
ALTER TABLE "Submission" ADD COLUMN "ariPhase" TEXT;
ALTER TABLE "Submission" ADD COLUMN "ariDecision" TEXT;
ALTER TABLE "Submission" ADD COLUMN "ariLastSyncAt" TIMESTAMP(3);
ALTER TABLE "Submission" ADD COLUMN "ariSendError" TEXT;

CREATE UNIQUE INDEX "Submission_ariSubmissionId_key" ON "Submission"("ariSubmissionId");

ALTER TABLE "Project" ADD COLUMN "thumbnailUrl" TEXT;

ALTER TABLE "JournalEntry" ADD COLUMN "imageUrls" TEXT[] DEFAULT ARRAY[]::TEXT[];

CREATE TABLE "AriWebhookDelivery" (
    "deliveryId" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AriWebhookDelivery_pkey" PRIMARY KEY ("deliveryId")
);
