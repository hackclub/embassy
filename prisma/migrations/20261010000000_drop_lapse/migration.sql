-- Lapse timelapses are built into Ari, so the journal attachment feature, its
-- frozen evidence snapshot and the Lapse identity link are all removed.
ALTER TABLE "User" DROP COLUMN "lapseUid",
  DROP COLUMN "lapseLinkedAt",
  DROP COLUMN "lapseTokenEncrypted";
DROP INDEX IF EXISTS "User_lapseUid_key";
ALTER TABLE "JournalEntry" DROP COLUMN "lapseIds",
  DROP COLUMN "lapseEvidence";
DELETE FROM "Account" WHERE provider = 'lapse';
