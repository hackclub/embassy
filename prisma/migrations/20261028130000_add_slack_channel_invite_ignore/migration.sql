-- CreateTable
CREATE TABLE "SlackChannelInviteIgnore" (
    "id" TEXT NOT NULL,
    "slackId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SlackChannelInviteIgnore_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SlackChannelInviteIgnore_slackId_key" ON "SlackChannelInviteIgnore"("slackId");
