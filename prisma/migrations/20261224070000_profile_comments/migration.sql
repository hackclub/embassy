ALTER TABLE "MakerProfile" ADD COLUMN "commentsEnabled" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "ProfileComment" (
    "id" TEXT NOT NULL,
    "profileUserId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),
    "deletedById" TEXT,

    CONSTRAINT "ProfileComment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProfileComment_body_length" CHECK (char_length("body") BETWEEN 1 AND 280)
);

CREATE TABLE "ProfileCommentReport" (
    "commentId" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,

    CONSTRAINT "ProfileCommentReport_pkey" PRIMARY KEY ("commentId","reporterId")
);

CREATE INDEX "ProfileComment_profileUserId_createdAt_idx" ON "ProfileComment"("profileUserId", "createdAt");

CREATE INDEX "ProfileCommentReport_resolvedAt_createdAt_idx" ON "ProfileCommentReport"("resolvedAt", "createdAt");

ALTER TABLE "ProfileComment" ADD CONSTRAINT "ProfileComment_profileUserId_fkey" FOREIGN KEY ("profileUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProfileComment" ADD CONSTRAINT "ProfileComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProfileCommentReport" ADD CONSTRAINT "ProfileCommentReport_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "ProfileComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProfileCommentReport" ADD CONSTRAINT "ProfileCommentReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
