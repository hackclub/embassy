ALTER TABLE "CommunityGoal" ADD COLUMN "targetShippedHours" INTEGER;

ALTER TABLE "CommunityGoal" ADD CONSTRAINT "CommunityGoal_targetShippedHours_check" CHECK ("targetShippedHours" > 0);
