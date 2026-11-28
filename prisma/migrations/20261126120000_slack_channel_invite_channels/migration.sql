-- existing rows keep an empty channelId until the invite service assigns them to the first configured channel
-- DropIndex
DROP INDEX "SlackChannelInvite_userId_key";

-- AlterTable
ALTER TABLE "SlackChannelInvite" ADD COLUMN     "channelId" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "SlackChannelLeave" (
    "id" TEXT NOT NULL,
    "slackId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SlackChannelLeave_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SlackChannelInvite_userId_channelId_key" ON "SlackChannelInvite"("userId", "channelId");

-- CreateIndex
CREATE UNIQUE INDEX "SlackChannelLeave_slackId_channelId_key" ON "SlackChannelLeave"("slackId", "channelId");
