ALTER TABLE "Submission" ADD COLUMN "measuredJournalSeconds" INTEGER;
ALTER TABLE "Submission" ADD COLUMN "shippedDemoUrl" TEXT;
ALTER TABLE "Submission" ADD COLUMN "shippedThumbnailUrl" TEXT;
ALTER TABLE "Submission" ADD COLUMN "countedShipIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Submission" ADD COLUMN "hoursCheckAt" TIMESTAMP(3);
ALTER TABLE "Submission" ADD COLUMN "hoursHold" JSONB;
ALTER TABLE "Submission" ADD COLUMN "releasedHackatimeNames" TEXT[] DEFAULT ARRAY[]::TEXT[];
