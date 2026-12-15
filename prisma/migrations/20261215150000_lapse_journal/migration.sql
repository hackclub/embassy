-- AlterTable
ALTER TABLE "JournalEntry" ADD COLUMN "unrecordedSeconds" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "LapseAccount" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "lapseUserId" TEXT,
    "accessTokenEncrypted" TEXT NOT NULL,
    "refreshTokenEncrypted" TEXT,
    "accessTokenExpiresAt" TIMESTAMP(3),
    "scope" TEXT,
    "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LapseAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalEntryLapse" (
    "id" TEXT NOT NULL,
    "journalEntryId" TEXT NOT NULL,
    "lapseTimelapseId" TEXT NOT NULL,
    "durationSeconds" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalEntryLapse_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LapseAccount_userId_key" ON "LapseAccount"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntryLapse_lapseTimelapseId_key" ON "JournalEntryLapse"("lapseTimelapseId");

-- CreateIndex
CREATE INDEX "JournalEntryLapse_journalEntryId_idx" ON "JournalEntryLapse"("journalEntryId");

-- AddForeignKey
ALTER TABLE "LapseAccount" ADD CONSTRAINT "LapseAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalEntryLapse" ADD CONSTRAINT "JournalEntryLapse_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
