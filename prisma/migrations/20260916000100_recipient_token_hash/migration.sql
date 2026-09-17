-- Magic-link token now stored encrypted (recipientToken) with a SHA-256 lookup
-- key (recipientTokenHash). Drop the plaintext-token uniqueness/index since the
-- column no longer holds a comparable value.
ALTER TABLE "PassportOrder" ADD COLUMN     "recipientTokenHash" TEXT;

DROP INDEX "PassportOrder_recipientToken_idx";
DROP INDEX "PassportOrder_recipientToken_key";

CREATE UNIQUE INDEX "PassportOrder_recipientTokenHash_key" ON "PassportOrder"("recipientTokenHash");
