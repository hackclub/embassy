ALTER TABLE "Project" ADD COLUMN "standoutAt" TIMESTAMP(3);

-- projects admins already picked for the home page
UPDATE "Project" SET "standoutAt" = "pinnedAt" WHERE "pinnedAt" IS NOT NULL;
