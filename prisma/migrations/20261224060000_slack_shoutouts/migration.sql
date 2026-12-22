ALTER TABLE "User" ADD COLUMN "celebrateInSlack" BOOLEAN NOT NULL DEFAULT true;

CREATE TYPE "SlackShoutoutKind" AS ENUM ('SHIP', 'STREAK');
CREATE TYPE "SlackShoutoutStatus" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'SKIPPED', 'FAILED');

CREATE TABLE "SlackShoutout" (
    "id" TEXT NOT NULL,
    "kind" "SlackShoutoutKind" NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "SlackShoutoutStatus" NOT NULL DEFAULT 'QUEUED',
    "projectId" TEXT,
    "submissionId" TEXT,
    "shipNumber" INTEGER,
    "streak" INTEGER,
    "personalBest" BOOLEAN NOT NULL DEFAULT false,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimedAt" TIMESTAMP(3),
    "channelId" TEXT,
    "messageTs" TEXT,
    "message" JSONB,
    "errorCode" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SlackShoutout_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SlackShoutoutCheer" (
    "shoutoutId" TEXT NOT NULL,
    "slackId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "actionTs" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SlackShoutoutCheer_pkey" PRIMARY KEY ("shoutoutId", "slackId")
);

CREATE UNIQUE INDEX "SlackShoutout_dedupeKey_key" ON "SlackShoutout"("dedupeKey");
CREATE INDEX "SlackShoutout_status_nextAttemptAt_idx" ON "SlackShoutout"("status", "nextAttemptAt");

ALTER TABLE "SlackShoutout" ADD CONSTRAINT "SlackShoutout_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SlackShoutoutCheer" ADD CONSTRAINT "SlackShoutoutCheer_shoutoutId_fkey" FOREIGN KEY ("shoutoutId") REFERENCES "SlackShoutout"("id") ON DELETE CASCADE ON UPDATE CASCADE;
