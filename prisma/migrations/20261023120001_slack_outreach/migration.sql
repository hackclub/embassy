-- CreateEnum
CREATE TYPE "SlackDmConsent" AS ENUM ('ALLOWED', 'DENIED');

-- CreateEnum
CREATE TYPE "SlackOutreachStatus" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'FAILED', 'UNREACHABLE', 'SKIPPED');

-- CreateEnum
CREATE TYPE "SlackOutreachRunStatus" AS ENUM ('RUNNING', 'PAUSED', 'DONE', 'CANCELLED');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "slackChannelJoinedAt" TIMESTAMP(3),
ADD COLUMN     "slackDmConsent" "SlackDmConsent" NOT NULL DEFAULT 'ALLOWED',
ADD COLUMN     "slackDmConsentAt" TIMESTAMP(3),
ADD COLUMN     "slackDmConsentSource" TEXT,
ADD COLUMN     "slackUnreachableAt" TIMESTAMP(3),
ADD COLUMN     "slackUnreachableReason" TEXT;

-- CreateTable
CREATE TABLE "SlackOutreach" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "runId" TEXT,
    "clientMsgId" TEXT NOT NULL,
    "status" "SlackOutreachStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "errorCode" TEXT,
    "messageTs" TEXT,
    "channelId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAttemptAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "SlackOutreach_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SlackOutreachRun" (
    "id" TEXT NOT NULL,
    "startedByUserId" TEXT NOT NULL,
    "status" "SlackOutreachRunStatus" NOT NULL DEFAULT 'RUNNING',
    "cancelRequestedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "SlackOutreachRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SlackOutreach_userId_key" ON "SlackOutreach"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "SlackOutreach_clientMsgId_key" ON "SlackOutreach"("clientMsgId");

-- CreateIndex
CREATE INDEX "SlackOutreach_runId_status_idx" ON "SlackOutreach"("runId", "status");

-- CreateIndex
CREATE INDEX "SlackOutreach_status_createdAt_idx" ON "SlackOutreach"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SlackOutreachRun_createdAt_idx" ON "SlackOutreachRun"("createdAt");

-- AddForeignKey
ALTER TABLE "SlackOutreach" ADD CONSTRAINT "SlackOutreach_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SlackOutreach" ADD CONSTRAINT "SlackOutreach_runId_fkey" FOREIGN KEY ("runId") REFERENCES "SlackOutreachRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;
