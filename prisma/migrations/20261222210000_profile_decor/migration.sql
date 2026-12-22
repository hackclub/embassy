ALTER TABLE "MakerProfile"
    ADD COLUMN "frame" TEXT NOT NULL DEFAULT 'plain',
    ADD COLUMN "background" TEXT NOT NULL DEFAULT 'silhouettes',
    ADD COLUMN "hover" TEXT NOT NULL DEFAULT 'none',
    ADD COLUMN "showcases" JSONB,
    ADD COLUMN "stickers" JSONB;
