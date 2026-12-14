-- CreateTable
CREATE TABLE "StreakFreezeGrant" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "messageKey" TEXT NOT NULL,
    "grantedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StreakFreezeGrant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StreakFreezeGrant_messageKey_key" ON "StreakFreezeGrant"("messageKey");

-- CreateIndex
CREATE INDEX "StreakFreezeGrant_userId_idx" ON "StreakFreezeGrant"("userId");

-- AddForeignKey
ALTER TABLE "StreakFreezeGrant" ADD CONSTRAINT "StreakFreezeGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
