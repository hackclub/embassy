-- Admin review hold on a project, plus the double-dip signal captured from
-- ships.hackclub.com when a submission is attempted.
--
-- `flaggedAt` is the flag itself: NULL means not flagged, non-NULL means held.
-- `flaggedById` is SET NULL if the admin who flagged it is ever deleted, which
-- must not silently clear the flag, so the flag lives on the timestamp.
ALTER TABLE "Project"
  ADD COLUMN IF NOT EXISTS "flaggedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "flaggedReason" TEXT,
  ADD COLUMN IF NOT EXISTS "flaggedById" TEXT;

ALTER TABLE "Project"
  ADD COLUMN IF NOT EXISTS "doubleDipYsws" TEXT,
  ADD COLUMN IF NOT EXISTS "doubleDipMatchedOn" TEXT,
  ADD COLUMN IF NOT EXISTS "doubleDipCheckedAt" TIMESTAMP(3);

-- The admin list filters on flag state and opens every project on first load,
-- so both need an index that leads with the flag.
CREATE INDEX IF NOT EXISTS "Project_flaggedAt_idx" ON "Project"("flaggedAt");

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_flaggedById_fkey" FOREIGN KEY ("flaggedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;