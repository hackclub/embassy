-- CreateTable
CREATE TABLE "ShopGift" (
    "id" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "recipientId" TEXT,
    "itemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "region" TEXT NOT NULL,
    "creditsSpent" INTEGER NOT NULL,
    "unitCostCents" INTEGER,
    "message" TEXT,
    "codeHash" TEXT NOT NULL,
    "codeEncrypted" TEXT NOT NULL,
    "shopOrderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "redeemedAt" TIMESTAMP(3),
    "canceledAt" TIMESTAMP(3),

    CONSTRAINT "ShopGift_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ShopGift_codeHash_key" ON "ShopGift"("codeHash");

-- CreateIndex
CREATE UNIQUE INDEX "ShopGift_shopOrderId_key" ON "ShopGift"("shopOrderId");

-- CreateIndex
CREATE INDEX "ShopGift_senderId_idx" ON "ShopGift"("senderId");

-- CreateIndex
CREATE INDEX "ShopGift_recipientId_idx" ON "ShopGift"("recipientId");

-- CreateIndex
CREATE INDEX "ShopGift_itemId_idx" ON "ShopGift"("itemId");

-- AddForeignKey
ALTER TABLE "ShopGift" ADD CONSTRAINT "ShopGift_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShopGift" ADD CONSTRAINT "ShopGift_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShopGift" ADD CONSTRAINT "ShopGift_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ShopItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShopGift" ADD CONSTRAINT "ShopGift_shopOrderId_fkey" FOREIGN KEY ("shopOrderId") REFERENCES "ShopOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ShopGift" ADD CONSTRAINT "ShopGift_quantity_check" CHECK ("quantity" > 0);
ALTER TABLE "ShopGift" ADD CONSTRAINT "ShopGift_creditsSpent_check" CHECK ("creditsSpent" >= 0);
