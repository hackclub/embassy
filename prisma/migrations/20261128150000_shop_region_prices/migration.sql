CREATE TABLE "ShopItemRegionPrice" (
    "id" TEXT NOT NULL,
    "shopItemId" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "price" INTEGER,
    "hidden" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ShopItemRegionPrice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ShopItemRegionPrice_shopItemId_region_key" ON "ShopItemRegionPrice"("shopItemId", "region");

ALTER TABLE "ShopItemRegionPrice" ADD CONSTRAINT "ShopItemRegionPrice_shopItemId_fkey" FOREIGN KEY ("shopItemId") REFERENCES "ShopItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
