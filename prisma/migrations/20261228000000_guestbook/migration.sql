ALTER TABLE "MakerProfile" ADD COLUMN "guestbookEnabled" BOOLEAN NOT NULL DEFAULT true;

-- whoever closed their page to comments keeps it closed
UPDATE "MakerProfile" SET "guestbookEnabled" = false WHERE "commentsEnabled" = false;

CREATE TABLE "GuestbookSticker" (
    "id" TEXT NOT NULL,
    "profileUserId" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "art" TEXT NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,

    CONSTRAINT "GuestbookSticker_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "GuestbookSticker_not_self" CHECK ("profileUserId" <> "visitorId"),
    CONSTRAINT "GuestbookSticker_in_bounds" CHECK ("x" BETWEEN 0 AND 100 AND "y" BETWEEN 0 AND 100)
);

CREATE UNIQUE INDEX "GuestbookSticker_profileUserId_visitorId_key" ON "GuestbookSticker"("profileUserId", "visitorId");

CREATE INDEX "GuestbookSticker_profileUserId_createdAt_idx" ON "GuestbookSticker"("profileUserId", "createdAt");

CREATE INDEX "GuestbookSticker_visitorId_idx" ON "GuestbookSticker"("visitorId");

ALTER TABLE "GuestbookSticker" ADD CONSTRAINT "GuestbookSticker_profileUserId_fkey" FOREIGN KEY ("profileUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "GuestbookSticker" ADD CONSTRAINT "GuestbookSticker_visitorId_fkey" FOREIGN KEY ("visitorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
