-- AlterTable
ALTER TABLE "User" ADD COLUMN "streakRemindersEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "StreakCelebration" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "streak" INTEGER NOT NULL,
    "status" "SlackOutreachStatus" NOT NULL DEFAULT 'QUEUED',
    "channelId" TEXT,
    "messageTs" TEXT,
    "errorCode" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StreakCelebration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StreakReminder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "status" "SlackOutreachStatus" NOT NULL DEFAULT 'QUEUED',
    "messageTs" TEXT,
    "errorCode" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StreakReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StreakCelebration_userId_day_key" ON "StreakCelebration"("userId", "day");

-- CreateIndex
CREATE INDEX "StreakCelebration_day_idx" ON "StreakCelebration"("day");

-- CreateIndex
CREATE UNIQUE INDEX "StreakReminder_userId_day_key" ON "StreakReminder"("userId", "day");

-- CreateIndex
CREATE INDEX "StreakReminder_day_idx" ON "StreakReminder"("day");

-- AddForeignKey
ALTER TABLE "StreakCelebration" ADD CONSTRAINT "StreakCelebration_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StreakReminder" ADD CONSTRAINT "StreakReminder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;