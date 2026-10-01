-- Community handle for the leaderboard (HCA Slack name, never a legal name).
-- Backfilled from `name` so existing boards keep their labels; going forward
-- auth.ts maintains displayName explicitly from the HCA identity.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "displayName" TEXT;
UPDATE "User" SET "displayName" = "name" WHERE "displayName" IS NULL AND "name" IS NOT NULL;

-- CreateTable
CREATE TABLE "RaffleDraw" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT NOT NULL,
    "entries" JSONB NOT NULL,
    "totalTickets" INTEGER NOT NULL,
    "winnerId" TEXT,
    "winnerName" TEXT NOT NULL,
    "winnerTickets" INTEGER NOT NULL,
    "winningTicket" INTEGER NOT NULL,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "RaffleDraw_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RaffleDraw_publishedAt_idx" ON "RaffleDraw"("publishedAt");

-- AddForeignKey
ALTER TABLE "RaffleDraw" ADD CONSTRAINT "RaffleDraw_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RaffleDraw" ADD CONSTRAINT "RaffleDraw_winnerId_fkey" FOREIGN KEY ("winnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
