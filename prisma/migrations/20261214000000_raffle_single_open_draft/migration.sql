-- keep only the newest unpublished draft; older ones were never public
DELETE FROM "RaffleDraw" older
USING "RaffleDraw" newer
WHERE older."publishedAt" IS NULL
  AND newer."publishedAt" IS NULL
  AND (older."createdAt", older."id") < (newer."createdAt", newer."id");

-- prisma cannot express partial indexes, so this lives only in sql
CREATE UNIQUE INDEX "RaffleDraw_single_open_draft" ON "RaffleDraw" ((true)) WHERE "publishedAt" IS NULL;
