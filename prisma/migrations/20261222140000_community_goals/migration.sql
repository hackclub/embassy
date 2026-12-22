-- CreateTable
CREATE TABLE "CommunityGoal" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "itemId" TEXT,
    "targetHours" INTEGER NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "canceledAt" TIMESTAMP(3),
    "reachedAt" TIMESTAMP(3),

    CONSTRAINT "CommunityGoal_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CommunityGoal_targetHours_check" CHECK ("targetHours" > 0),
    CONSTRAINT "CommunityGoal_days_check" CHECK ("endsOn" >= "startsOn")
);

-- CreateIndex
CREATE INDEX "CommunityGoal_endsOn_idx" ON "CommunityGoal"("endsOn");

-- CreateIndex
CREATE INDEX "CommunityGoal_itemId_idx" ON "CommunityGoal"("itemId");

-- AddForeignKey
ALTER TABLE "CommunityGoal" ADD CONSTRAINT "CommunityGoal_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ShopItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommunityGoal" ADD CONSTRAINT "CommunityGoal_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
