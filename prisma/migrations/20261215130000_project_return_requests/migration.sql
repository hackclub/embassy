-- CreateTable
CREATE TABLE "ProjectReturnRequest" (
    "id" TEXT NOT NULL,
    "requesterSlackId" TEXT NOT NULL,
    "requesterUserId" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "messageTs" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectReturnRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProjectReturnRequest_submissionId_idx" ON "ProjectReturnRequest"("submissionId");

-- CreateIndex
CREATE INDEX "ProjectReturnRequest_expiresAt_idx" ON "ProjectReturnRequest"("expiresAt");
