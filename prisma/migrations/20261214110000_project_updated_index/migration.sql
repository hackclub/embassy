CREATE INDEX "Project_updatedAt_id_idx" ON "Project"("updatedAt" DESC, "id" DESC) WHERE "deletedAt" IS NULL AND "flaggedAt" IS NULL;
