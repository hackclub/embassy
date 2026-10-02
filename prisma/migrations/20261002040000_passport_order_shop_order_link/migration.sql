-- Link a shop-bought PassportOrder back to the ShopOrder that paid for it.
--
-- Without this link a "cancel & refund" of the shop order returned the credits
-- while the PassportOrder stayed queued for fulfilment, so the buyer kept the
-- passport *and* the credits — and the still-active PassportOrder blocked them
-- from ever buying another one.
ALTER TABLE "PassportOrder"
  ADD COLUMN IF NOT EXISTS "shopOrderId" TEXT;

CREATE INDEX IF NOT EXISTS "PassportOrder_shopOrderId_idx" ON "PassportOrder"("shopOrderId");
