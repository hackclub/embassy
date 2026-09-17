-- Lapse identity on users (mirrors the Hackatime link pattern); journal
-- attachments store selected timelapse IDs + a frozen review snapshot so
-- reviewers can open lapses even if tokens later expire or lapse is down.
ALTER TABLE "User"
  ADD COLUMN "lapseUid" TEXT,
  ADD COLUMN "lapseLinkedAt" TIMESTAMP(3),
  ADD COLUMN "lapseTokenEncrypted" TEXT;
CREATE UNIQUE INDEX "User_lapseUid_key" ON "User"("lapseUid");
ALTER TABLE "JournalEntry"
  ADD COLUMN "lapseIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "capturedSeconds" INTEGER,
  ADD COLUMN "lapseEvidence" JSONB;

