-- GitHub handle captured from the Hackatime profile when a maker links it.
-- Feeds the "GitHub Username" column on the Unified submission push.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "hackatimeGithubUsername" TEXT;