-- Compare-and-set token for the Unified Airtable create.
--
-- The webhook (after every acceptance) and `bun run push:unified <id>` can run
-- at the same moment. Both used to read unifiedAirtableRecordId = NULL and
-- POST, leaving two Unified records for one submission with nothing downstream
-- able to detect it. Setting this column first makes exactly one caller win the
-- race; it is cleared on success and on failure so retries still work.
ALTER TABLE "Submission"
  ADD COLUMN IF NOT EXISTS "unifiedClaimedAt" TIMESTAMP(3);
