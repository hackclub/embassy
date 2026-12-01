-- CreateTable
CREATE TABLE "SlackChannelInvite" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "SlackOutreachStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAttemptAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "SlackChannelInvite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SlackChannelInvite_userId_key" ON "SlackChannelInvite"("userId");

-- CreateIndex
CREATE INDEX "SlackChannelInvite_status_createdAt_idx" ON "SlackChannelInvite"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "SlackChannelInvite" ADD CONSTRAINT "SlackChannelInvite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
