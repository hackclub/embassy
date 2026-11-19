
import { z } from "zod";

export type AttentionTone = "error" | "neutral";

export type Attention = {
  tone: AttentionTone;
  label: string;
  detail?: string;
};

export const reviewReasonSchema = z
  .string()
  .trim()
  .min(10, "Give the maker a reason they can act on: at least 10 characters.")
  .max(500, "Reason is too long");

export function formatAriSendError(error: string | null | undefined): string | null {
  const trimmed = (error ?? "").trim();
  if (!trimmed) return null;
  return trimmed;
}

export function ariSendAttention(
  error: string | null | undefined,
): Attention | null {
  const detail = formatAriSendError(error);
  if (!detail) return null;
  return { tone: "error", label: "Ari send failed", detail };
}

export type UnifiedAttentionInput = {
  unifiedAirtableRecordId: string | null;
  unifiedSentAt: string | Date | null;
  unifiedError: string | null;
};

function formatSentAt(value: string | Date): string | null {
  const date = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? null : date.toLocaleString("en-GB");
}

export function unifiedAttention(input: UnifiedAttentionInput): Attention {
  const error = (input.unifiedError ?? "").trim();
  if (error) {
    return { tone: "error", label: "Unified push failed", detail: error };
  }
  if (input.unifiedAirtableRecordId) {
    const sentAt = input.unifiedSentAt ? formatSentAt(input.unifiedSentAt) : null;
    return {
      tone: "neutral",
      label: "In Unified",
      detail: sentAt
        ? `Record ${input.unifiedAirtableRecordId} · pushed ${sentAt}`
        : `Record ${input.unifiedAirtableRecordId}`,
    };
  }
  return {
    tone: "neutral",
    label: "Not in Unified",
    detail: "Expected: only an accepted, Ari-approved final is forwarded.",
  };
}

export const ADMIN_SETTABLE_STATUSES = ["DRAFT", "SUBMITTED", "REJECTED"] as const;

export type AdminSettableStatus = (typeof ADMIN_SETTABLE_STATUSES)[number];

// statuses still open on the maker's side, which block them from shipping again
export const resubmittableStatuses: ReadonlySet<string> = new Set([
  "DRAFT",
  "SUBMITTED",
  "FRAUD_REVIEW",
]);

export function isAdminSettableStatus(
  status: string,
): status is AdminSettableStatus {
  return (ADMIN_SETTABLE_STATUSES as readonly string[]).includes(status);
}

export function submissionStatusLabel(status: string): string {
  return status === "FRAUD_REVIEW" ? "Fraud review" : status;
}

const HOURS_EPSILON = 0.05;

export function eligibilityAttention(eligible: boolean | null | undefined): Attention | null {
  if (eligible === true) return null;
  if (eligible === false) {
    return {
      tone: "error",
      label: "Not YSWS-eligible",
      detail:
        "Hack Club Accounts says this maker cannot be shipped a reward. Both " +
        "verification_status and ysws_eligible have to be true. Fix it in Hack Club " +
        "Accounts. Editing it here will not reach Unified.",
    };
  }
  return {
    tone: "neutral",
    label: "YSWS eligibility unknown",
    detail:
      "Hack Club Accounts sent no ysws_eligible flag for this maker, so the push " +
      "was allowed through rather than blocked. Worth checking if this account is " +
      "meant to be shipping rewards.",
  };
}

export type DeflationInput = {
  ariApprovedHours: number | null;
  hackatimeHours: number | null;
  unexplained: boolean;
};

function fmtHours(hours: number): string {
  return `${Math.round(hours * 10) / 10}h`;
}

export function deflationAttention(input: DeflationInput): Attention | null {
  if (input.ariApprovedHours == null || input.hackatimeHours == null) return null;
  const cut = input.hackatimeHours - input.ariApprovedHours;
  if (cut < HOURS_EPSILON) return null;

  const approved = fmtHours(input.ariApprovedHours);
  const recorded = fmtHours(input.hackatimeHours);
  const cutBy = fmtHours(cut);

  return input.unexplained
    ? {
        tone: "error",
        label: "Hours cut with no reason given",
        detail:
          `Ari approved ${approved} of the ${recorded} Hackatime recorded: ${cutBy} cut, ` +
          `and the approval carried no justification. Check the review in Ari and appeal if it ` +
          `does not hold up. Embassy's credits already paid out the lower figure, so this is ` +
          `the only place the two numbers can still be compared.`,
      }
    : {
        tone: "neutral",
        label: "Hours reduced by the reviewer",
        detail:
          `Ari approved ${approved} of the ${recorded} Hackatime recorded: ${cutBy} cut, ` +
          `with a stated reason. Credits were paid on the approved figure, not ours.`,
      };
}
