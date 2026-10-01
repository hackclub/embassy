-- Multi Hackatime projects per project/submission. Existing single values are
-- backfilled into one-element arrays, so no maker loses their tracked source.
ALTER TABLE "Project" ADD COLUMN "hackatimeProjects" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

UPDATE "Project" SET "hackatimeProjects" = ARRAY["hackatimeProject"]
WHERE "hackatimeProject" IS NOT NULL AND btrim("hackatimeProject") <> '';

ALTER TABLE "Submission" ADD COLUMN "hackatimeSourceProjects" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

UPDATE "Submission" SET "hackatimeSourceProjects" = ARRAY["hackatimeSourceProject"]
WHERE "hackatimeSourceProject" IS NOT NULL AND btrim("hackatimeSourceProject") <> '';

ALTER TABLE "Project" DROP COLUMN "hackatimeProject";
ALTER TABLE "Submission" DROP COLUMN "hackatimeSourceProject";

DROP INDEX IF EXISTS "Submission_hackatimeSourceUid_hackatimeSourceProject_idx";
CREATE INDEX "Submission_hackatimeSourceUid_hackatimeSourceProjects_idx"
  ON "Submission" USING GIN ("hackatimeSourceProjects");
