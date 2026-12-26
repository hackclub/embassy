ALTER TABLE "Vote" ADD COLUMN "projectId" TEXT;

-- only the oldest vote per maker and project gets the column, the rest stay null and still count
UPDATE "Vote" AS target
SET "projectId" = oldest."projectId"
FROM (
    SELECT DISTINCT ON (submission."projectId", vote."userId") vote."id", submission."projectId"
    FROM "Vote" AS vote
    JOIN "Submission" AS submission ON submission."id" = vote."submissionId"
    WHERE submission."projectId" IS NOT NULL
    ORDER BY submission."projectId", vote."userId", vote."createdAt", vote."id"
) AS oldest
WHERE target."id" = oldest."id";

CREATE UNIQUE INDEX "Vote_projectId_userId_key" ON "Vote"("projectId", "userId");
