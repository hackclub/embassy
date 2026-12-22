CREATE TABLE "MakerProfile" (
    "userId" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "usernameChangedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MakerProfile_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "MakerProfile_username_format" CHECK (
        char_length("username") BETWEEN 3 AND 20
        AND "username" ~ '^[a-z0-9]+([_-][a-z0-9]+)*$'
    )
);

CREATE TABLE "UsernameHold" (
    "username" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "releasedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UsernameHold_pkey" PRIMARY KEY ("username")
);

CREATE TABLE "ProfileHiddenProject" (
    "userId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,

    CONSTRAINT "ProfileHiddenProject_pkey" PRIMARY KEY ("userId","projectId")
);

CREATE UNIQUE INDEX "MakerProfile_username_key" ON "MakerProfile"("username");

CREATE INDEX "ProfileHiddenProject_projectId_idx" ON "ProfileHiddenProject"("projectId");

ALTER TABLE "MakerProfile" ADD CONSTRAINT "MakerProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProfileHiddenProject" ADD CONSTRAINT "ProfileHiddenProject_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProfileHiddenProject" ADD CONSTRAINT "ProfileHiddenProject_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
