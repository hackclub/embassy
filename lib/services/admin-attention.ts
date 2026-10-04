// What an admin has to be able to see, and to act on, for one submission:
// a failed forward to Ari, the Unified handoff state, and the reason an admin
// gave when overriding a status.
//
// Framework-agnostic on purpose (no `next/*` imports) so the same code runs on
// the server page and in the client list, and so each tone decision is stated
// once rather than re-derived per surface. `reviewReasonSchema` lives here
// rather than in the `"use server"` action module because that module cannot
// export a non-async value, so a schema declared there is untestable.

import { z } from "zod";

/** Visual weight of an admin-facing state. Never widen this for a soft state. */
export type AttentionTone = "error" | "neutral";

export type Attention = {
  tone: AttentionTone;
  /** Short label for a row or a definition list. Never a colour word. */
  label: string;
  /** The full reason, shown in text so it is not tooltip-only. */
  detail?: string;
};

/**
 * The reason an admin gives when overriding a submission's status.
 *
 * CONTEXT.md R10: two independent first-person accounts in #meta name
 * copy-pasted rejections with no per-project reason as the single most-cited
 * YSWS failure. `reviewReason` is the field the maker reads, so a template
 * written by the server is a rejection nobody can act on. Hence: required,
 * trimmed, and long enough that "no" or "bad" cannot satisfy it.
 */
export const reviewReasonSchema = z
  .string()
  .trim()
  .min(10, "Give the maker a reason they can act on — at least 10 characters.")
  .max(500, "Reason is too long");

/**
 * Normalises a stored send error for display.
 *
 * Ari's errors are written verbatim into `Submission.ariSendError` and can be
 * an empty-ish string; a blank reason must still produce something the admin
 * can read rather than an empty alert.
 */
export function formatAriSendError(error: string | null | undefined): string | null {
  const trimmed = (error ?? "").trim();
  if (!trimmed) return null;
  return trimmed;
}

/**
 * Ari-forward failure, or `null` when there is nothing wrong.
 *
 * This is a real error, always: `ariSendError` is only ever written by a failed
 * `sendSubmissionToAri`, so unlike the Unified state below it is never the
 * expected resting condition.
 */
export function ariSendAttention(
  error: string | null | undefined,
): Attention | null {
  const detail = formatAriSendError(error);
  if (!detail) return null;
  return { tone: "error", label: "Ari send failed", detail };
}

export type UnifiedAttentionInput = {
  unifiedAirtableRecordId: string | null;
  /** ISO string or Date; the list passes strings, the page passes Dates. */
  unifiedSentAt: string | Date | null;
  unifiedError: string | null;
};

function formatSentAt(value: string | Date): string | null {
  const date = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? null : date.toLocaleString("en-GB");
}

/**
 * Where a submission stands with the Unified handoff.
 *
 * Most submissions are *never meant* to reach Unified — only an ACCEPTED,
 * Ari-approved final does — so "not there" is the normal state and is reported
 * at `neutral` tone. Presenting it as a warning would train admins to ignore
 * the panel, which is the opposite of what the error line is for.
 * `unifiedError` remains the only error signal.
 */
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
    detail: "Expected — only an accepted, Ari-approved final is forwarded.",
  };
}

/**
 * The statuses an admin may set by hand.
 *
 * `ACCEPTED` is deliberately absent. Credits are the payout, so approving is not
 * an administrative tidying-up — it is Ari's decision to return. An override
 * that wrote ACCEPTED produced a row with no Ari decision behind it, which read
 * as approved in this very panel while blocking the real webhook path
 * (`review.approved` returns early on an already-ACCEPTED row) and leaving the
 * project unsettleable, since `settle-approved` only pays a SUBMITTED row.
 *
 * Every other status stays available: holding a submission back is a judgement
 * call an admin can reasonably make, and refusing to let them approve one is not
 * a judgement call at all.
 */
export const ADMIN_SETTABLE_STATUSES = ["DRAFT", "SUBMITTED", "REJECTED"] as const;

export type AdminSettableStatus = (typeof ADMIN_SETTABLE_STATUSES)[number];

/**
 * Can an admin set this status by hand?
 *
 * Lives here rather than inline in the action because that module is
 * `"use server"` and cannot export a non-async value, so a guard declared there
 * would be structurally untestable — the same reason `reviewReasonSchema` is here.
 */
export function isAdminSettableStatus(
  status: string,
): status is AdminSettableStatus {
  return (ADMIN_SETTABLE_STATUSES as readonly string[]).includes(status);
}

/** Below this, a difference is float noise rather than a decision. */
const HOURS_EPSILON = 0.05;

/**
 * Whether Hack Club Accounts says this maker can be shipped a reward.
 *
 * `true` is the normal case and says nothing, so it returns null. `false` is an
 * error: the record is approved and the credits are paid, but nobody can be
 * shipped anything. `null` is neutral rather than an error, because it means HCA
 * did not send the flag at all -- that is missing data to check, not a known
 * ineligibility, and treating it as an error would cry wolf on every maker
 * signed up before the field existed.
 */
export function eligibilityAttention(eligible: boolean | null | undefined): Attention | null {
  if (eligible === true) return null;
  if (eligible === false) {
    return {
      tone: "error",
      label: "Not YSWS-eligible",
      detail:
        "Hack Club Accounts says this maker cannot be shipped a reward. Both " +
        "verification_status and ysws_eligible have to be true. Fix it in Hack Club " +
        "Accounts — editing it here will not reach Unified.",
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
  /** What Ari's reviewer approved. Null on deliveries that carried no figure. */
  ariApprovedHours: number | null;
  /** Hackatime's cumulative total as snapshotted at submit time. */
  hackatimeHours: number | null;
  /** The approval event carried no `justification.deflation_reason`. */
  unexplained: boolean;
};

function fmtHours(hours: number): string {
  return `${Math.round(hours * 10) / 10}h`;
}

/**
 * Ari's reviewer awarded fewer hours than Hackatime recorded.
 *
 * This is not automatically a mistake — reviewers legitimately cut hours, and
 * Ari carries a `deflation_reason` precisely so the cut can be explained. But it
 * is the one number a maker cannot see for themselves, it is irreversible once
 * credited, and `#meta` has a 100-reply thread on blanket 25–90% cuts applied by
 * script with an identical template and no stated reason, costing makers
 * thousands of credits each.
 *
 * So it is surfaced at `error` tone rather than `neutral`, because the admin's
 * job here is to notice and appeal, not to admire. The distinction that matters
 * is `unexplained`: a cut with a stated reason is a review decision, and one
 * without is an appeal waiting to happen.
 *
 * Returns `null` when there is no cut, so it costs a normal approval nothing.
 */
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
          `Ari approved ${approved} of the ${recorded} Hackatime recorded — ${cutBy} cut, ` +
          `and the approval carried no justification. Check the review in Ari and appeal if it ` +
          `does not hold up. Embassy's credits already paid out the lower figure, so this is ` +
          `the only place the two numbers can still be compared.`,
      }
    : {
        tone: "neutral",
        label: "Hours reduced by the reviewer",
        detail:
          `Ari approved ${approved} of the ${recorded} Hackatime recorded — ${cutBy} cut, ` +
          `with a stated reason. Credits were paid on the approved figure, not ours.`,
      };
}
