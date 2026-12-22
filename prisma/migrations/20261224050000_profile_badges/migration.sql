CREATE TABLE "ProfileBadgeAward" (
    "userId" TEXT NOT NULL,
    "badge" TEXT NOT NULL,
    "awardedById" TEXT NOT NULL,
    "awardedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProfileBadgeAward_pkey" PRIMARY KEY ("userId", "badge")
);

CREATE INDEX "ProfileBadgeAward_badge_idx" ON "ProfileBadgeAward"("badge");

ALTER TABLE "ProfileBadgeAward" ADD CONSTRAINT "ProfileBadgeAward_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ProfileBadgePicture" (
    "badge" TEXT NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "credit" TEXT,
    "uploadedById" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProfileBadgePicture_pkey" PRIMARY KEY ("badge")
);
