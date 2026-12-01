-- How the maker discovered Embassy, asked once in the login flow.
-- discoverySource is one of: slack | email | friend | other.
-- discoveryDetail holds free text when the source is "other".
-- (Airtable mirroring deferred: the Users mirror will pick these columns up
-- when that work lands.)
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "discoverySource" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "discoveryDetail" TEXT;
