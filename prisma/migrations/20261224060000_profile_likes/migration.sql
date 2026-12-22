CREATE TABLE "ProfileLike" (
    "likerId" TEXT NOT NULL,
    "profileUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProfileLike_pkey" PRIMARY KEY ("likerId","profileUserId"),
    CONSTRAINT "ProfileLike_not_self" CHECK ("likerId" <> "profileUserId")
);

CREATE TABLE "MakerFollow" (
    "followerId" TEXT NOT NULL,
    "followedId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MakerFollow_pkey" PRIMARY KEY ("followerId","followedId"),
    CONSTRAINT "MakerFollow_not_self" CHECK ("followerId" <> "followedId")
);

CREATE INDEX "ProfileLike_profileUserId_idx" ON "ProfileLike"("profileUserId");

CREATE INDEX "MakerFollow_followedId_idx" ON "MakerFollow"("followedId");

ALTER TABLE "ProfileLike" ADD CONSTRAINT "ProfileLike_likerId_fkey" FOREIGN KEY ("likerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProfileLike" ADD CONSTRAINT "ProfileLike_profileUserId_fkey" FOREIGN KEY ("profileUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MakerFollow" ADD CONSTRAINT "MakerFollow_followerId_fkey" FOREIGN KEY ("followerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MakerFollow" ADD CONSTRAINT "MakerFollow_followedId_fkey" FOREIGN KEY ("followedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
