-- Align the DB default with the code default (least-drift). All key creation
-- passes explicit scopes; this only removes the schema/code discrepancy (#11).
ALTER TABLE "YSWS"
  ALTER COLUMN "apiKeyScopes" SET DEFAULT ARRAY['orders:read', 'orders:write']::text[];
