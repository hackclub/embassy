-- CreateTable
CREATE TABLE "StampGrant" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "messageKey" TEXT NOT NULL,
    "grantedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StampGrant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StampGrant_messageKey_key" ON "StampGrant"("messageKey");

-- CreateIndex
CREATE INDEX "StampGrant_userId_idx" ON "StampGrant"("userId");

-- AddForeignKey
ALTER TABLE "StampGrant" ADD CONSTRAINT "StampGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
