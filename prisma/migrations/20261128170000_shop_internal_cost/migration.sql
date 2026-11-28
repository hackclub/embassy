CREATE TYPE "ShopFulfillmentMethod" AS ENUM ('SHIPPED', 'GRANT');

ALTER TABLE "ShopItem" ADD COLUMN "costCents" INTEGER,
ADD COLUMN "sourcingUrl" TEXT,
ADD COLUMN "sourcingNotes" TEXT,
ADD COLUMN "separateQueue" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "ShopItemRegionPrice" ADD COLUMN "costCents" INTEGER;

ALTER TABLE "ShopOrder" ADD COLUMN "fulfillmentMethod" "ShopFulfillmentMethod",
ADD COLUMN "actualCostCents" INTEGER,
ADD COLUMN "fallbackGrantCents" INTEGER,
ADD COLUMN "fallbackGrantReason" TEXT;

UPDATE "ShopItem" SET "separateQueue" = true WHERE "category" = 'passport';
