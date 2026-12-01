-- CreateTable
CREATE TABLE "SlackDirectDm" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "slackId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" "SlackOutreachStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "errorCode" TEXT,
    "channelId" TEXT,
    "messageTs" TEXT,
    "skipReason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAttemptAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "SlackDirectDm_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SlackDirectDm_status_createdAt_idx" ON "SlackDirectDm"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SlackDirectDm_slackId_createdAt_idx" ON "SlackDirectDm"("slackId", "createdAt");

-- AddForeignKey
ALTER TABLE "SlackDirectDm" ADD CONSTRAINT "SlackDirectDm_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;