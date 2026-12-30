-- AlterTable
ALTER TABLE "SlackCampaign" ADD COLUMN     "givesFirstStamps" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "SlackCampaignDelivery" ADD COLUMN     "pressedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "FirstStampsReward" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "hackatimeUid" TEXT NOT NULL,
    "deliveryId" TEXT,
    "amount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FirstStampsReward_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FirstStampsReward_userId_key" ON "FirstStampsReward"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "FirstStampsReward_hackatimeUid_key" ON "FirstStampsReward"("hackatimeUid");

-- CreateIndex
CREATE UNIQUE INDEX "FirstStampsReward_deliveryId_key" ON "FirstStampsReward"("deliveryId");

-- AddForeignKey
ALTER TABLE "FirstStampsReward" ADD CONSTRAINT "FirstStampsReward_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FirstStampsReward" ADD CONSTRAINT "FirstStampsReward_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "SlackCampaignDelivery"("id") ON DELETE SET NULL ON UPDATE CASCADE;
