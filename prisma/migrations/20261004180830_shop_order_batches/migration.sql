-- Named piles of shop orders for post-office runs. Deleting a batch just
-- unlinks its orders (FK is SET NULL).
CREATE TABLE "OrderBatch" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "OrderBatch_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrderBatch_name_key" ON "OrderBatch"("name");

ALTER TABLE "ShopOrder" ADD COLUMN "batchId" TEXT;

CREATE INDEX "ShopOrder_batchId_idx" ON "ShopOrder"("batchId");

ALTER TABLE "ShopOrder"
  ADD CONSTRAINT "ShopOrder_batchId_fkey"
  FOREIGN KEY ("batchId") REFERENCES "OrderBatch"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
