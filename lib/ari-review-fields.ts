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
  let hours: number | undefined;
  if (review.approved_seconds != null) {
    hours = review.approved_seconds / 3600;
  } else if (review.approved_minutes != null) {
    hours = review.approved_minutes / 60;
  } else if (review.approved_hours != null) {
    hours = review.approved_hours;
  } else {
    return undefined;
  }

  // Subtract program-added hours (debug time, etc.) that should not count toward the award
  const programMinutes = review.minutes_breakdown?.program;
  const programSeconds = review.seconds_breakdown?.program;
  let programHours = 0;
  if (typeof programMinutes === "number" && programMinutes > 0) {
    programHours = programMinutes / 60;
  } else if (typeof programSeconds === "number" && programSeconds > 0) {
    programHours = programSeconds / 3600;
  }
  // journal hours ride in the program bucket because ari caps one journal entry at a day
  const payableHours = Math.max(0, options.payableProgramHours ?? 0);
  hours -= Math.max(0, programHours - payableHours);

  return hours;
}

export function reviewerJustification(review: AriReview): {
  ariTechnicalFeatures?: string;
  ariHackatimeProjects?: string;
  ariDeflationReason?: string;
  ariHoursReasoning?: string;
  ariAdditionalJustification?: string;
} {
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