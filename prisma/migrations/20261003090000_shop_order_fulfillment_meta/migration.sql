-- Fulfillment metadata: record who processed a prize order, when, and where it
-- went (grant link / tracking URL).
ALTER TABLE "ShopOrder"
  ADD COLUMN "fulfillmentNote" TEXT,
  ADD COLUMN "fulfilledAt" TIMESTAMP(3),
  ADD COLUMN "fulfilledById" TEXT,
  ADD COLUMN "cancelledAt" TIMESTAMP(3),
  ADD COLUMN "cancelledById" TEXT;

-- The admin queue filters on status far more than it did before.
CREATE INDEX "ShopOrder_status_idx" ON "ShopOrder"("status");

ALTER TABLE "ShopOrder"
  ADD CONSTRAINT "ShopOrder_fulfilledById_fkey"
  FOREIGN KEY ("fulfilledById") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ShopOrder"
  ADD CONSTRAINT "ShopOrder_cancelledById_fkey"
  FOREIGN KEY ("cancelledById") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
