-- ARI hours reasoning and additional justification
ALTER TABLE "Submission" ADD COLUMN IF NOT EXISTS "ariHoursReasoning" TEXT;
ALTER TABLE "Submission" ADD COLUMN IF NOT EXISTS "ariAdditionalJustification" TEXT;
