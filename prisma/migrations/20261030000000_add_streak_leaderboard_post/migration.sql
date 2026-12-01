-- one row per UTC day the daily leaderboard was posted, so the cron is idempotent
CREATE TABLE "StreakLeaderboardPost" (
    "id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "messageTs" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StreakLeaderboardPost_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StreakLeaderboardPost_day_key" ON "StreakLeaderboardPost"("day");
