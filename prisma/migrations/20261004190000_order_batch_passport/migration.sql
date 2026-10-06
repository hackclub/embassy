-- Passport-order batches. A join table so a batch can be created or deleted
-- without touching the orders themselves.
CREATE TABLE "OrderBatchPassport" (
  "batchId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,

  CONSTRAINT "OrderBatchPassport_pkey" PRIMARY KEY ("batchId", "orderId")
);

CREATE INDEX "OrderBatchPassport_orderId_idx" ON "OrderBatchPassport"("orderId");

ALTER TABLE "OrderBatchPassport"
  ADD CONSTRAINT "OrderBatchPassport_batchId_fkey"
  FOREIGN KEY ("batchId") REFERENCES "OrderBatch"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
