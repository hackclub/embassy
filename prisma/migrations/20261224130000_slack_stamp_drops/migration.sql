CREATE TABLE "SlackStampDrop" (
    "id" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL DEFAULT 2,
    "status" "SlackOutreachStatus" NOT NULL DEFAULT 'QUEUED',
    "scheduledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "errorCode" TEXT,
    "messageTs" TEXT,
    "claimedAt" TIMESTAMP(3),
    "claimedByUserId" TEXT,
    "claimedBySlackId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAttemptAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    CONSTRAINT "SlackStampDrop_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SlackStampDropSchedule" (
    "channelId" TEXT NOT NULL,
    "nextDropAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SlackStampDropSchedule_pkey" PRIMARY KEY ("channelId")
);

CREATE INDEX "SlackStampDrop_status_scheduledAt_idx" ON "SlackStampDrop"("status", "scheduledAt");
CREATE INDEX "SlackStampDrop_channelId_createdAt_idx" ON "SlackStampDrop"("channelId", "createdAt");
CREATE INDEX "SlackStampDropSchedule_nextDropAt_idx" ON "SlackStampDropSchedule"("nextDropAt");
