CREATE TABLE "HackatimeDay" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "hackatimeUid" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "seconds" INTEGER NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HackatimeDay_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "HackatimeDay_userId_day_key" ON "HackatimeDay"("userId", "day");
CREATE INDEX "HackatimeDay_day_idx" ON "HackatimeDay"("day");
CREATE INDEX "HackatimeDay_hackatimeUid_idx" ON "HackatimeDay"("hackatimeUid");

ALTER TABLE "HackatimeDay" ADD CONSTRAINT "HackatimeDay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
