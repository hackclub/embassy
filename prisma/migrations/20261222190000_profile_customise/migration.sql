ALTER TABLE "MakerProfile"
    ADD COLUMN "bio" TEXT,
    ADD COLUMN "links" TEXT[] DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "accent" TEXT NOT NULL DEFAULT 'violet',
    ADD COLUMN "funTag" TEXT,
    ADD COLUMN "funTagRolledAt" TIMESTAMP(3),
    ADD CONSTRAINT "MakerProfile_bio_length" CHECK (char_length("bio") <= 160),
    ADD CONSTRAINT "MakerProfile_links_count" CHECK (cardinality("links") <= 4);

CREATE TABLE "ProfileTag" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProfileTag_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProfileTagAward" (
    "userId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,
    "awardedById" TEXT NOT NULL,
    "awardedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProfileTagAward_pkey" PRIMARY KEY ("userId","tagId")
);

CREATE UNIQUE INDEX "ProfileTag_name_key" ON "ProfileTag"("name");

CREATE INDEX "ProfileTagAward_tagId_idx" ON "ProfileTagAward"("tagId");

ALTER TABLE "ProfileTagAward" ADD CONSTRAINT "ProfileTagAward_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProfileTagAward" ADD CONSTRAINT "ProfileTagAward_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "ProfileTag"("id") ON DELETE CASCADE ON UPDATE CASCADE;
