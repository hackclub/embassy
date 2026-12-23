import { MAX_REVIEWABLE_HOURS } from "@/lib/constants";
import {
  blockedByUnclearJournal,
  heldForHoursCheck,
  type HoursChecks,
} from "@/lib/services/attentionHours";

export type AttentionSeverity = "urgent" | "watch";

export type AttentionSubmission = {
  id: string;
  projectId: string | null;
  status: string;
  createdAt: string;
  creditsAwarded: number | null;
  hackatimeHours: number | null;
  ariApprovedHours: number | null;
  ariDecision: string | null;
  ariSendError: string | null;
  ariFraudVerdict: string | null;
  ariFraudTrustScore: number | null;
  ariFraudCheckedAt: string | null;
  unifiedAirtableRecordId: string | null;
  unifiedError: string | null;
  unifiedSentAt: string | null;
  unifiedClaimedAt: string | null;
};

export type AttentionPanelInput = {
  checkedAt: string;
  superadmin: boolean;
  staleAfterDays: number;
  submissions: readonly AttentionSubmission[];
  unexplainedDeflationIds: readonly string[];
  approvalsWithoutHoursIds: readonly string[];
  unauthorizedAttemptsLast24h: number;
  ledgerMismatchedUsers: number;
  balancesWithNoMovements: number;
  hoursChecks: HoursChecks;
};

export type AttentionFinding = {
  id: string;
  severity: AttentionSeverity;
  count: number;
  label: string;
  detail: string;
  href: string;
  linkLabel: string;
  since?: string | null;
};

export type AttentionPanelResult = {
  checkedAt: string;
  allClear: boolean;
  headline: string;
  findings: AttentionFinding[];
};

export const ATTENTION_ALL_CLEAR_HEADLINE = "Nothing needs attention.";

const PROJECTS_HREF = "/admin/projects";
const USERS_HREF = "/admin/users";
const ACTIVITY_HREF = "/admin/activity";
const DAY_MS = 86_400_000;
const CEILING = MAX_REVIEWABLE_HOURS.toLocaleString("en-GB");

function blank(value: string | null): boolean {
  return (value ?? "").trim().length === 0;
}

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

function ageInDays(iso: string, now: Date): number {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return 0;
  return Math.max(0, (now.getTime() - then) / DAY_MS);
}

function submissionHref(rows: readonly AttentionSubmission[]): string {
  const only = rows.length === 1 ? rows[0] : undefined;
  return only?.projectId ? `/admin/projects/${only.projectId}` : PROJECTS_HREF;
}

function submissionLinkLabel(rows: readonly AttentionSubmission[]): string {
  return rows.length === 1 ? "Open the project" : "Open the projects";
}

function approvedForUnified(row: AttentionSubmission): boolean {
  return row.status === "ACCEPTED" && row.ariDecision === "approved";
}

function list(parts: readonly string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

function zeroCreditAward(
  rows: readonly AttentionSubmission[],
): AttentionFinding | null {
  const zero = rows.filter(
    (row) =>
      row.status === "ACCEPTED" &&
      row.creditsAwarded === 0 &&
      row.ariApprovedHours !== 0,
  );
  if (zero.length === 0) return null;

  const overCeiling = zero.filter(
    (row) => row.ariApprovedHours != null && row.ariApprovedHours > MAX_REVIEWABLE_HOURS,
  );
  const noFigure = zero.filter((row) => row.ariApprovedHours == null);

  const causes: string[] = [];
  if (overCeiling.length > 0) {
    causes.push(
      `${overCeiling.length} ${plural(overCeiling.length, "carried", "carried")} more than the ${CEILING}h ceiling, which pays nothing by design`,
    );
  }
  if (noFigure.length > 0) {
    causes.push(
      `${noFigure.length} ${plural(noFigure.length, "has", "have")} no hours figure on the approval at all`,
    );
  }
  const rounded = zero.length - overCeiling.length - noFigure.length;
  if (rounded > 0) {
    causes.push(
      `${rounded} ${plural(rounded, "was", "were")} approved for so few hours that ${plural(rounded, "it", "they")} rounded down to no credits`,
    );
  }

  return {
    id: "zero-credit-award",
    severity: "urgent",
    count: zero.length,
    label: `Approved and paid nothing (${zero.length} ${plural(zero.length, "submission", "submissions")})`,
    detail:
      "These are settled as accepted, so nothing is going to award them later and " +
      `the maker reads their own page as shipped. ${list(causes)}. Each one needs ` +
      "a deliberate decision rather than a silent zero.",
    href: submissionHref(zero),
    linkLabel: submissionLinkLabel(zero),
  };
}

function ariFraudFailed(rows: readonly AttentionSubmission[]): AttentionFinding | null {
  const failed = rows.filter((row) => row.ariFraudVerdict === "failed");
  if (failed.length === 0) return null;

  const paid = failed.filter((row) => (row.creditsAwarded ?? 0) > 0);
  const unpaid = failed.filter((row) => (row.creditsAwarded ?? 0) === 0);
  const unscored = failed.filter((row) => row.ariFraudTrustScore == null);

  const causes: string[] = [];
  if (paid.length > 0) {
    causes.push(
      `${paid.length} ${plural(paid.length, "has", "have")} already paid credits on top of a failed check`,
    );
  }
  if (unpaid.length > 0) {
    causes.push(
      `${unpaid.length} ${plural(unpaid.length, "has", "have")} not been paid yet, so nothing needs unwinding there`,
    );
  }
  if (unscored.length > 0) {
    causes.push(
      `${unscored.length} ${plural(unscored.length, "carries", "carry")} no trust score, so Ari gave a verdict with nothing behind it to judge`,
    );
  }

  return {
    id: "ari-fraud-failed",
    severity: "urgent",
    count: failed.length,
    label: `Failed Ari's fraud check (${failed.length} ${plural(failed.length, "submission", "submissions")})`,
    detail:
      "Ari ran its fraud check on these and said no. Nothing was awarded or " +
      "reversed automatically, because Ari runs this check before reviewers and " +
      `a verdict can land either side of an approval. ${list(causes)}. Each one ` +
      "needs a deliberate decision here.",
    href: submissionHref(failed),
    linkLabel: submissionLinkLabel(failed),
  };
}

function ledgerDrift(input: AttentionPanelInput): AttentionFinding | null {
  const drifted = input.ledgerMismatchedUsers + input.balancesWithNoMovements;
  if (drifted <= 0) return null;

  const stranded =
    input.balancesWithNoMovements > 0
      ? ` ${input.balancesWithNoMovements} ${plural(input.balancesWithNoMovements, "has", "have")} a balance with no movements behind it at all.`
      : "";

  return {
    id: "ledger-drift",
    severity: "urgent",
    count: drifted,
    label: `Balances that disagree with their own credit history (${drifted} ${plural(drifted, "maker", "makers")})`,
    detail:
      "Every credit movement writes a ledger row in the same transaction as the " +
      "balance, so anything here is a place where that did not hold. A maker on " +
      `this list can spend credits that were never earned.${stranded}`,
    href: USERS_HREF,
    linkLabel: "Open users",
  };
}

function unifiedHandoffIncomplete(
  rows: readonly AttentionSubmission[],
): AttentionFinding | null {
  const incomplete = rows.filter(
    (row) => approvedForUnified(row) && row.unifiedSentAt == null,
  );
  if (incomplete.length === 0) return null;

  const errored = incomplete.filter((row) => !blank(row.unifiedError));
  const held = incomplete.filter(
    (row) => row.unifiedClaimedAt != null && blank(row.unifiedAirtableRecordId),
  );
  const stalled = incomplete.filter(
    (row) =>
      blank(row.unifiedError) &&
      row.unifiedClaimedAt == null &&
      blank(row.unifiedAirtableRecordId),
  );

  const causes: string[] = [];
  if (errored.length > 0) {
    causes.push(`${errored.length} recorded a push error`);
  }
  if (held.length > 0) {
    causes.push(
      `${held.length} ${plural(held.length, "holds", "hold")} a push claim with no record id, so the retry refuses until the claim is cleared`,
    );
  }
  if (stalled.length > 0) {
    causes.push(
      `${stalled.length} ${plural(stalled.length, "was", "were")} never attempted and have no record id at all`,
    );
  }

  return {
    id: "unified-handoff-incomplete",
    severity: "urgent",
    count: incomplete.length,
    label: `Approved but never reached Unified (${incomplete.length} ${plural(incomplete.length, "submission", "submissions")})`,
    detail:
      "Unified is where the programme claims these hours, so a submission with " +
      `no push time is claiming nothing. ${list(causes)}.`,
    href: submissionHref(incomplete),
    linkLabel: submissionLinkLabel(incomplete),
  };
}

function unexplainedDeflation(
  rows: readonly AttentionSubmission[],
  flagged: readonly string[],
): AttentionFinding | null {
  const flaggedIds = new Set(flagged);
  const cut = rows.filter(
    (row) =>
      flaggedIds.has(row.id) &&
      row.ariApprovedHours != null &&
      row.hackatimeHours != null &&
      row.hackatimeHours - row.ariApprovedHours >= 0.05,
  );
  if (cut.length === 0) return null;

  return {
    id: "unexplained-deflation",
    severity: "urgent",
    count: cut.length,
    label: `Hours cut with no reason given (${cut.length} ${plural(cut.length, "submission", "submissions")})`,
    detail:
      "The reviewer approved fewer hours than Hackatime recorded and gave no reason " +
      "for the cut. Credits were already paid on the lower figure, so querying " +
      "the reviewer in Ari is the only remedy left.",
    href: submissionHref(cut),
    linkLabel: submissionLinkLabel(cut),
  };
}

function ariSendFailure(
  rows: readonly AttentionSubmission[],
): AttentionFinding | null {
  const failed = rows.filter((row) => !blank(row.ariSendError));
  if (failed.length === 0) return null;

  return {
    id: "ari-send-failure",
    severity: "watch",
    count: failed.length,
    label: `Never made it to Ari (${failed.length} ${plural(failed.length, "submission", "submissions")})`,
    detail:
      "The forward to Ari failed and recorded why, so the submission has not " +
      "been reviewed and cannot earn credits. The maker can read the same " +
      "message, which is why this is a watch item rather than an urgent one.",
    href: submissionHref(failed),
    linkLabel: submissionLinkLabel(failed),
  };
}

function staleSubmissions(
  rows: readonly AttentionSubmission[],
  now: Date,
  staleAfterDays: number,
): AttentionFinding | null {
  const stale = rows.filter(
    (row) =>
      row.status === "SUBMITTED" &&
      ageInDays(row.createdAt, now) > staleAfterDays,
  );
  if (stale.length === 0) return null;

  const oldest = stale.reduce((worst, row) =>
    ageInDays(row.createdAt, now) > ageInDays(worst.createdAt, now) ? row : worst,
  );

  return {
    id: "stale-submission",
    severity: "watch",
    count: stale.length,
    label: `Waiting on a decision for over ${staleAfterDays} days (${stale.length} ${plural(stale.length, "submission", "submissions")})`,
    detail:
      `The oldest has been open ${Math.round(ageInDays(oldest.createdAt, now))} ` +
      "days. Ari sets its own turnaround, but a maker blocked this long cannot " +
      "submit anything else.",
    href: submissionHref(stale),
    linkLabel: submissionLinkLabel(stale),
  };
}

function approvalWithoutHours(
  rows: readonly AttentionSubmission[],
  flagged: readonly string[],
): AttentionFinding | null {
  const flaggedIds = new Set(flagged);
  const unsettled = rows.filter(
    (row) =>
      flaggedIds.has(row.id) &&
      row.status === "SUBMITTED" &&
      row.creditsAwarded == null,
  );
  if (unsettled.length === 0) return null;

  return {
    id: "approval-without-hours",
    severity: "urgent",
    count: unsettled.length,
    label: `Approved with no hours figure (${unsettled.length} ${plural(unsettled.length, "submission", "submissions")})`,
    detail:
      "Ari approved and sent no hours figure, so nothing was credited and the " +
      "submission is still waiting. That is an Ari data problem rather than a " +
      "problem with the maker's project, so it belongs in #hq-ari and not in an " +
      "edit on this side.",
    href: submissionHref(unsettled),
    linkLabel: submissionLinkLabel(unsettled),
  };
}

function unauthorizedAttempts(input: AttentionPanelInput): AttentionFinding | null {
  if (!input.superadmin) return null;
  if (input.unauthorizedAttemptsLast24h <= 0) return null;

  return {
    id: "unauthorized-attempts",
    severity: "urgent",
    count: input.unauthorizedAttemptsLast24h,
    label: `Blocked access attempts in the last day (${input.unauthorizedAttemptsLast24h})`,
    detail:
      "An organizer reached for an order belonging to an organisation they are " +
      "not a member of. Two actions write this and both are recipient-detail " +
      "and tracking-token calls, so a run of them is worth reading in the log.",
    href: ACTIVITY_HREF,
    linkLabel: "Open the log",
  };
}

type AttentionCheck = (input: AttentionPanelInput) => AttentionFinding | null;

const CHECKS: readonly AttentionCheck[] = [
  (input) => heldForHoursCheck(input.hoursChecks.heldShips),
  (input) => blockedByUnclearJournal(input.hoursChecks.unclearJournals),
  (input) => zeroCreditAward(input.submissions),
  (input) => ariFraudFailed(input.submissions),
  (input) => ledgerDrift(input),
  (input) => unifiedHandoffIncomplete(input.submissions),
  (input) => unexplainedDeflation(input.submissions, input.unexplainedDeflationIds),
  (input) => ariSendFailure(input.submissions),
  (input) =>
    staleSubmissions(
      input.submissions,
      new Date(input.checkedAt),
      input.staleAfterDays,
    ),
  (input) =>
    input.superadmin
      ? approvalWithoutHours(input.submissions, input.approvalsWithoutHoursIds)
      : null,
  unauthorizedAttempts,
];

export function detectAttention(input: AttentionPanelInput): AttentionPanelResult {
  const findings = CHECKS.map((check) => check(input)).filter(
    (finding): finding is AttentionFinding => finding !== null,
  );
  const allClear = findings.length === 0;

  return {
    checkedAt: input.checkedAt,
    allClear,
    headline: allClear ? ATTENTION_ALL_CLEAR_HEADLINE : summarise(findings),
    findings,
  };
}

function summarise(findings: readonly AttentionFinding[]): string {
  const urgent = findings.filter((f) => f.severity === "urgent").length;
  if (urgent === 0) {
    return `${findings.length} ${plural(findings.length, "thing", "things")} to keep an eye on, nothing urgent.`;
  }
  const noun = plural(findings.length, "finding", "findings");
  return `${urgent} of ${findings.length} ${noun} ${plural(urgent, "needs", "need")} someone now.`;
}