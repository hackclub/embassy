-- Existing Project links are mutable and cannot prove the original source.
-- Leave legacy snapshots NULL; application accounting fails closed until an
-- operator reconciles them against historical Hackatime/Ari records.
ALTER TABLE "Submission"
  ADD COLUMN "hackatimeSourceUid" TEXT,
  ADD COLUMN "hackatimeSourceProject" TEXT,
  ADD COLUMN "hackatimeSourceStartDate" TEXT;

CREATE INDEX "Submission_hackatimeSourceUid_hackatimeSourceProject_idx"
  ON "Submission"("hackatimeSourceUid", "hackatimeSourceProject");
