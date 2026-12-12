-- CreateEnum
CREATE TYPE "ThesisIdempotencyState" AS ENUM ('RUNNING', 'DONE');

-- CreateTable
CREATE TABLE "ThesisAdminNonce" (
    "id" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ThesisAdminNonce_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ThesisAdminIdempotency" (
    "id" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "bodyHash" TEXT NOT NULL,
    "state" "ThesisIdempotencyState" NOT NULL DEFAULT 'RUNNING',
    "status" INTEGER,
    "responseBody" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ThesisAdminIdempotency_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ThesisAdminNonce_createdAt_idx" ON "ThesisAdminNonce"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ThesisAdminNonce_keyId_nonce_key" ON "ThesisAdminNonce"("keyId", "nonce");

-- CreateIndex
CREATE INDEX "ThesisAdminIdempotency_createdAt_idx" ON "ThesisAdminIdempotency"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ThesisAdminIdempotency_keyId_key_key" ON "ThesisAdminIdempotency"("keyId", "key");
