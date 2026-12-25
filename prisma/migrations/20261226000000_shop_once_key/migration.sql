ALTER TABLE "ShopOrder" ADD COLUMN "onceKey" TEXT;
ALTER TABLE "ShopGift" ADD COLUMN "onceKey" TEXT;
CREATE UNIQUE INDEX "ShopOrder_userId_onceKey_key" ON "ShopOrder"("userId", "onceKey");
CREATE UNIQUE INDEX "ShopGift_senderId_onceKey_key" ON "ShopGift"("senderId", "onceKey");
