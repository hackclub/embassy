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

function approvedSecondsFrom(review: {
  approved_seconds?: number | null;
  approved_minutes?: number | null;
  approved_hours?: number | null;
}): number | undefined {
  if (review.approved_seconds != null) return Math.round(review.approved_seconds);
  if (review.approved_minutes != null) return Math.round(review.approved_minutes * 60);
  if (review.approved_hours != null) return Math.round(review.approved_hours * 3600);
  return undefined;
}

export function approvedHoursFrom(review: {
  approved_seconds?: number | null;
  approved_minutes?: number | null;
  approved_hours?: number | null;
  minutes_breakdown?: {
    hackatime?: number | null;
    journals?: number | null;
    lapse?: number | null;
    program?: number | null;
  } | null;
  seconds_breakdown?: {
    hackatime?: number | null;
    journals?: number | null;
    lapse?: number | null;
    program?: number | null;
  } | null;
}, options: { payableProgramHours?: number | null } = {}): number | undefined {
  const approvedSeconds = approvedSecondsFrom(review);
  if (approvedSeconds === undefined) return undefined;

  const programMinutes = review.minutes_breakdown?.program;
  const programSeconds = review.seconds_breakdown?.program;
  let programTotalSeconds = 0;
  if (typeof programMinutes === "number" && programMinutes > 0) {
    programTotalSeconds = Math.round(programMinutes * 60);
  } else if (typeof programSeconds === "number" && programSeconds > 0) {
    programTotalSeconds = Math.round(programSeconds);
  }
  // journal hours ride in the program bucket because ari caps one journal entry at a day
  const payableSeconds = Math.round(Math.max(0, options.payableProgramHours ?? 0) * 3600);
  const deductedSeconds = Math.max(0, programTotalSeconds - payableSeconds);

  return Math.max(0, approvedSeconds - deductedSeconds) / 3600;
}

type ThesisJustificationFields = {
  ariHoursJustification?: string;
  ariDuplicateJustification?: string;
  ariAgeJustification?: string;
  ariLapseLinks?: string;
  ariFraudOutcome?: string;
  ariFraudReviewTrustScore?: number;
  ariFraudNote?: string;
  ariFraudCreditedHours?: number;
  ariFraudClaimedHours?: number;
};

function trimmedText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function normalizedLapseLinks(value: unknown): string | null {
  const text = Array.isArray(value) ? value.join("\n") : trimmedText(value);
  if (!text) return null;
  const links = text
    .split(/[\s,]+/)
    .filter((link) => /^https?:\/\//i.test(link));
  const unique = [...new Set(links)];
  return unique.length > 0 ? unique.join("\n") : null;
}

function thesisJustification(review: AriReview): ThesisJustificationFields {
  const wire = review.justification as Record<string, unknown> | null | undefined;
  if (!wire) return {};
  const hours = trimmedText(wire.hours_justification);
  const duplicate = trimmedText(wire.duplicate_justification);
  const age = trimmedText(wire.age_justification);
  const lapseLinks = normalizedLapseLinks(wire.lapse_links);
  const fraud =
    typeof wire.fraud === "object" && wire.fraud !== null && !Array.isArray(wire.fraud)
      ? (wire.fraud as Record<string, unknown>)
      : null;
  const outcome = trimmedText(fraud?.outcome);
  const trustScore = finiteNumber(fraud?.trust_score);
  const note = trimmedText(fraud?.note);
  const creditedHours = finiteNumber(fraud?.credited_hours);
  const claimedHours = finiteNumber(fraud?.claimed_hours);
  return {
    ...(hours ? { ariHoursJustification: hours } : {}),
    ...(duplicate ? { ariDuplicateJustification: duplicate } : {}),
    ...(age ? { ariAgeJustification: age } : {}),
    ...(lapseLinks ? { ariLapseLinks: lapseLinks } : {}),
    ...(outcome ? { ariFraudOutcome: outcome } : {}),
    ...(trustScore !== null ? { ariFraudReviewTrustScore: trustScore } : {}),
    ...(note ? { ariFraudNote: note } : {}),
    ...(creditedHours !== null ? { ariFraudCreditedHours: creditedHours } : {}),
    ...(claimedHours !== null ? { ariFraudClaimedHours: claimedHours } : {}),
  };
}

export function reviewerJustification(review: AriReview): {
  ariTechnicalFeatures?: string;
  ariHackatimeProjects?: string;
  ariDeflationReason?: string;
  ariHoursReasoning?: string;
  ariAdditionalJustification?: string;
} & ThesisJustificationFields {
  const justification = review.justification;
  return {
    ...(justification?.technical_features?.trim()
      ? { ariTechnicalFeatures: justification.technical_features }
      : {}),
    ...(justification?.hackatime_projects?.trim()
      ? { ariHackatimeProjects: justification.hackatime_projects }
      : {}),
    ...(justification?.deflation_reason?.trim()
      ? { ariDeflationReason: justification.deflation_reason }
      : {}),
    ...(justification?.hours_reasoning?.trim()
      ? { ariHoursReasoning: justification.hours_reasoning }
      : {}),
    ...(justification?.additional_justification?.trim()
      ? { ariAdditionalJustification: justification.additional_justification }
      : {}),
    ...thesisJustification(review),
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

export function lowestTrustScore(
  checks: readonly AriFraudCheck[],
): number | null {
  const scores = checks
    .map((check) => check.trust_score)
    .filter((score): score is number => typeof score === "number" && Number.isFinite(score));
  return scores.length === 0 ? null : Math.min(...scores);
}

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

type BreakdownBuckets = {
  hackatime?: number | null;
  journals?: number | null;
  lapse?: number | null;
  program?: number | null;
} | null | undefined;

function bucketTotal(buckets: BreakdownBuckets): number {
  if (!buckets) return 0;
  return [buckets.hackatime, buckets.journals, buckets.lapse, buckets.program].reduce<number>(
    (total, value) => total + (typeof value === "number" && value > 0 ? value : 0),
    0,
  );
}

type DeflationReview = Parameters<typeof approvedHoursFrom>[0];

// ari adds lapse time on top of hackatime without removing the overlap, so its absolute
// hours can exceed what the maker claimed. only its deflation ratio is trusted.
export function deflatedClaimedHours(
  review: DeflationReview,
  claimedHours: number | null | undefined,
  options: { payableProgramHours?: number | null } = {},
): number | undefined {
  const reportedHours = approvedHoursFrom(review, options);
  if (reportedHours === undefined) return undefined;
  if (claimedHours == null || !Number.isFinite(claimedHours) || claimedHours <= 0) {
    return reportedHours;
  }

  const rawApprovedSeconds = approvedSecondsFrom(review) ?? 0;
  const verifiedSeconds =
    bucketTotal(review.seconds_breakdown) || bucketTotal(review.minutes_breakdown) * 60;
  if (verifiedSeconds <= 0) return Math.min(claimedHours, reportedHours);

  const deflationRatio = Math.min(1, rawApprovedSeconds / verifiedSeconds);
  // also capped by what ari reported, so a breakdown that is already post-deflation cannot overpay
  return Math.min(claimedHours * deflationRatio, reportedHours);
}
