-- CreateTable
CREATE TABLE "ProfileEmojiBlock" (
    "name" TEXT NOT NULL,
    "blockedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProfileEmojiBlock_pkey" PRIMARY KEY ("name")
);
