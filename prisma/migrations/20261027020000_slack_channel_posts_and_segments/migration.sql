-- AlterTable
ALTER TABLE "SlackCampaign" ADD COLUMN     "segments" "SlackCampaignSegment"[] DEFAULT ARRAY['ALL']::"SlackCampaignSegment"[],
ALTER COLUMN "segment" SET DEFAULT 'ALL';

-- CreateTable
CREATE TABLE "SlackChannelPost" (
    "id" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" "SlackOutreachStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "errorCode" TEXT,
    "messageTs" TEXT,
    "skipReason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAttemptAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "SlackChannelPost_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SlackChannelPost_status_createdAt_idx" ON "SlackChannelPost"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SlackChannelPost_channelId_createdAt_idx" ON "SlackChannelPost"("channelId", "createdAt");
