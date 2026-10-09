import type { AriFraudCheck, AriReview } from "@hackclub/ari";

export type AriReviewWithSeconds = AriReview & {
  approved_seconds?: number | null;
  seconds_breakdown?: {
    hackatime?: number | null;
    journals?: number | null;
    lapse?: number | null;
    program?: number | null;
  } | null;
};

export function approvedHoursFrom(review: {
  approved_seconds?: number | null;
  approved_minutes?: number | null;
  approved_hours?: number | null;
}): number | undefined {
  if (review.approved_seconds != null) return review.approved_seconds / 3600;
  if (review.approved_minutes != null) return review.approved_minutes / 60;
  if (review.approved_hours != null) return review.approved_hours;
  return undefined;
}

export function reviewerJustification(review: AriReview): {
  ariTechnicalFeatures?: string;
  ariHackatimeProjects?: string;
} {
  const justification = review.justification;
  return {
    ...(justification?.technical_features?.trim()
      ? { ariTechnicalFeatures: justification.technical_features }
      : {}),
    ...(justification?.hackatime_projects?.trim()
      ? { ariHackatimeProjects: justification.hackatime_projects }
      : {}),
  };
}

const MAX_FRAUD_CHECKS = 20;
const MAX_FRAUD_JUSTIFICATION = 600;

export type AriStoredFraudCheck = {
  slack_id: string | null;
  trust_score: number | null;
  justification: string | null;
};

export type AriFraudRecord = {
  ariFraudVerdict: string;
  ariFraudTrustScore: number | null;
  ariFraudChecks: AriStoredFraudCheck[];
};

/**
 * The weakest identity decides a fraud verdict, so the headline score is the
 * minimum across checks. A null means Ari reported no score at all, which is not
 * the same as a score of zero and must not be thresholded as one.
 */
export function lowestTrustScore(
  checks: readonly AriFraudCheck[],
): number | null {
  const scores = checks
    .map((check) => check.trust_score)
    .filter((score): score is number => typeof score === "number" && Number.isFinite(score));
  return scores.length === 0 ? null : Math.min(...scores);
}

/**
 * Ari sends one check per maker and collaborator, so the list is unbounded from
 * our side and a webhook body is attacker-influenced through those identities.
 * Cap the count and the free text before anything reaches the database.
 */
export function sanitizedFraudChecks(
  checks: readonly AriFraudCheck[],
): AriStoredFraudCheck[] {
  return checks.slice(0, MAX_FRAUD_CHECKS).map((check) => ({
    slack_id: check.slack_id ?? null,
    trust_score:
      typeof check.trust_score === "number" && Number.isFinite(check.trust_score)
        ? check.trust_score
        : null,
    justification: (check.justification ?? "")
      .slice(0, MAX_FRAUD_JUSTIFICATION)
      .trim() || null,
  }));
}

/**
 * parseEvent only checks that payload.event is a string, so a review.fraud
 * delivery can reach us with checks absent or not an array. Ari retries a 5xx
 * forever, so the choice is between storing a reduced record and blocking the
 * queue for the whole program.
 */
function fraudChecksOf(fraud: {
  checks?: readonly AriFraudCheck[] | null;
}): readonly AriFraudCheck[] {
  return Array.isArray(fraud.checks) ? fraud.checks : [];
}

export function fraudRecord(fraud: {
  verdict: string;
  checks?: readonly AriFraudCheck[] | null;
}): AriFraudRecord {
  const checks = fraudChecksOf(fraud);
  return {
    ariFraudVerdict: fraud.verdict,
    ariFraudTrustScore: lowestTrustScore(checks),
    ariFraudChecks: sanitizedFraudChecks(checks),
  };
}