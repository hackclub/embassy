-- CreateEnum
CREATE TYPE "BudgetEntrySource" AS ENUM ('HCB', 'MANUAL');

-- CreateEnum
CREATE TYPE "BudgetCategory" AS ENUM ('INCOME', 'FULFILLMENT', 'EXTERNAL', 'FINE', 'TRANSFER', 'OTHER');

-- CreateTable
CREATE TABLE "BudgetEntry" (
    "id" TEXT NOT NULL,
    "source" "BudgetEntrySource" NOT NULL,
    "hcbTransactionId" TEXT,
    "amountCents" INTEGER NOT NULL,
    "memo" TEXT NOT NULL,
    "category" "BudgetCategory" NOT NULL DEFAULT 'OTHER',
    "categoryLocked" BOOLEAN NOT NULL DEFAULT false,
    "occurredOn" DATE NOT NULL,
    "pending" BOOLEAN NOT NULL DEFAULT false,
    "receiptMissing" BOOLEAN NOT NULL DEFAULT false,
    "hcbUrl" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "excludedAt" TIMESTAMP(3),
    "excludedById" TEXT,
    "excludeReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BudgetEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetOrderExclusion" (
    "shopOrderId" TEXT NOT NULL,
    "reason" TEXT,
    "excludedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BudgetOrderExclusion_pkey" PRIMARY KEY ("shopOrderId")
);

-- CreateTable
CREATE TABLE "BudgetSyncState" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "hcbSyncedAt" TIMESTAMP(3),
    "hcbBalanceCents" INTEGER,
    "hcbTotalRaisedCents" INTEGER,
    "hcbError" TEXT,
    "airtableHours" DOUBLE PRECISION,
    "airtableRecords" INTEGER,
    "airtableSyncedAt" TIMESTAMP(3),
    "airtableError" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BudgetSyncState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetReminderPost" (
    "day" TEXT NOT NULL,
    "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BudgetReminderPost_pkey" PRIMARY KEY ("day")
);

-- CreateIndex
CREATE UNIQUE INDEX "BudgetEntry_hcbTransactionId_key" ON "BudgetEntry"("hcbTransactionId");

-- CreateIndex
CREATE INDEX "BudgetEntry_occurredOn_idx" ON "BudgetEntry"("occurredOn");

-- CreateIndex
CREATE INDEX "BudgetEntry_category_idx" ON "BudgetEntry"("category");
