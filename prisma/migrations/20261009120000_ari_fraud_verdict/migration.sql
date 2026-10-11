-- Ari's fraud check verdict, as sent on the `review.fraud` webhook event.
--
-- `fraud.verdict` is 'passed' or 'failed' and `fraud.checks` carries one entry
-- per identity Ari ran the check against, each with a nullable `trust_score` and
-- a free-text `justification`. The single scalar `ariFraudTrustScore` is the
-- lowest score across those checks, since the weakest identity is the one that
-- determines the verdict, and a null means Ari reported no score at all rather
-- than a score of zero.
--
-- Nothing here moves money. Ari runs the fraud check before reviewers, so a
-- `failed` verdict can arrive before we have awarded credits for the submission
-- at all, and reversing on it would claw back credits from a submission that
-- was never paid. The webhook records this and raises it on the admin attention
-- panel; a human decides. See docs/ARI-FRAUD.md.
ALTER TABLE "Submission" ADD COLUMN "ariFraudVerdict" TEXT;
ALTER TABLE "Submission" ADD COLUMN "ariFraudTrustScore" DOUBLE PRECISION;
ALTER TABLE "Submission" ADD COLUMN "ariFraudChecks" JSONB;
ALTER TABLE "Submission" ADD COLUMN "ariFraudCheckedAt" TIMESTAMP(3);

-- The attention panel looks for failed verdicts specifically, and the panel
-- already runs on an unindexed window of submissions ordered by updatedAt.
CREATE INDEX "Submission_ariFraudVerdict_idx" ON "Submission"("ariFraudVerdict");