-- reviewer's reason for cutting approved hours; the large-YSWS template
-- carries it whenever tracked hours exceed approved.
ALTER TABLE "Submission" ADD COLUMN "ariDeflationReason" TEXT;
