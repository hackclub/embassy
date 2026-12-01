-- AlterTable: refresh tokens now carry a family id so a rotated (reused) token
-- can revoke its whole lineage, and so a hard lifetime cap can be computed
-- from the family's first issuance instead of sliding forever.
ALTER TABLE "McpOAuthRefreshToken" ADD COLUMN "familyId" TEXT;

-- Existing tokens predate families; each one becomes its own family.
UPDATE "McpOAuthRefreshToken" SET "familyId" = "id" WHERE "familyId" IS NULL;

ALTER TABLE "McpOAuthRefreshToken" ALTER COLUMN "familyId" SET NOT NULL;

-- CreateIndex
CREATE INDEX "McpOAuthRefreshToken_familyId_idx" ON "McpOAuthRefreshToken"("familyId");