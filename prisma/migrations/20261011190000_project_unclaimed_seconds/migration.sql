-- Hours that Hackatime reports but no journal entry has claimed yet. A maker
-- whose link was dead when they wrote cannot claim the backlog by journaling
-- again, so it waits here until they link once more, instead of vanishing.
ALTER TABLE "Project" ADD COLUMN "unclaimedSeconds" INTEGER NOT NULL DEFAULT 0;