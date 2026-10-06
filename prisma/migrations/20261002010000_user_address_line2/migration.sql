-- Second address line from the HCA identity claim. Optional in Unified, but
-- without the column the field can never be populated at all.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "addressLine2" TEXT;