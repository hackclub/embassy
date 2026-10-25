-- CreateEnum
CREATE TYPE "SlackCampaignSegment" AS ENUM ('NEVER_STARTED', 'PROJECT_NO_JOURNAL', 'JOURNALING_NO_SHIP', 'SHIPPED', 'REJECTED', 'LAPSED');

-- CreateEnum
CREATE TYPE "SlackCampaignStatus" AS ENUM ('DRAFT', 'ACTIVE', 'CANCELLED', 'COMPLETED');

-- CreateTable
CREATE TABLE "SlackCampaign" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "segment" "SlackCampaignSegment" NOT NULL,
    "status" "SlackCampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "cancelRequestedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "SlackCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SlackCampaignDelivery" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "SlackOutreachStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "errorCode" TEXT,
    "messageTs" TEXT,
    "channelId" TEXT,
    "skipReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAttemptAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "SlackCampaignDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SlackCampaign_status_createdAt_idx" ON "SlackCampaign"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SlackCampaignDelivery_campaignId_status_idx" ON "SlackCampaignDelivery"("campaignId", "status");

-- CreateIndex
CREATE INDEX "SlackCampaignDelivery_status_createdAt_idx" ON "SlackCampaignDelivery"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SlackCampaignDelivery_campaignId_userId_key" ON "SlackCampaignDelivery"("campaignId", "userId");

-- AddForeignKey
ALTER TABLE "SlackCampaign" ADD CONSTRAINT "SlackCampaign_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SlackCampaignDelivery" ADD CONSTRAINT "SlackCampaignDelivery_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "SlackCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SlackCampaignDelivery" ADD CONSTRAINT "SlackCampaignDelivery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;