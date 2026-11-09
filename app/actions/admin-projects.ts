"use server";

// >400 lines by design: every admin write path for projects lives here so the
// permission and audit envelope has one choke point. Add a new admin project
// action to this file, not a sibling.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { auditLog } from "@/lib/audit";
import {
  rateLimitIdentifier,
  RATE_LIMITS,
  type RateLimitConfig,
} from "@/lib/rate-limit";
import { sendSubmissionToAri } from "@/lib/ari";
import {
  isUnifiedEnabled,
  PENDING_UNIFIED_WHERE,
  pushFinalSubmission,
  type UnifiedPushResult,
} from "@/lib/unified";
import { findDoubleDip } from "@/lib/double-dip";
import { getBaseUrl } from "@/lib/base-url";
import { fraudReviewMessage } from "@/lib/fraud-review";
import {
  isAdminSettableStatus,
  reviewReasonSchema,
} from "@/lib/services/admin-attention";
import {
  notifyMakerOfFraudReview,
  notifyMakerOfReview,
  notifyMakerOfRevert,
} from "@/lib/services/review-notify.service";
import {
  lockSubmissionUser,
  reverseSubmissionCredits,
} from "@/lib/submission-accounting";
import { decideJournalReview } from "@/lib/services/journalReview.service";
import { Prisma } from "@/generated/prisma/client";
import type { AdminFormState } from "./admin";

async function requireAdmin(limit: RateLimitConfig = RATE_LIMITS.adminWrite) {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin/projects");
  if (!hasRole(actor.role, "ADMIN")) {
    throw new Error("Admins and superadmins can manage projects.");
  }
  const quota = await rateLimitIdentifier(`user:${actor.id}`, limit);
  if (!quota.allowed) throw new Error("Too many attempts. Try again later.");
  return actor;
}

const idSchema = z.object({ id: z.string().min(1) });

const flagSchema = z.object({
  id: z.string().min(1),
  reason: z.string().trim().max(500, "Reason is too long").optional(),
});

export async function flagProjectAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Not allowed." };
  }
  const parsed = flagSchema.safeParse({
    id: formData.get("id"),
    reason: formData.get("reason") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid project." };
  }

  const project = await prisma.project.findUnique({
    where: { id: parsed.data.id },
    select: { id: true, title: true, flaggedAt: true },
  });
  if (!project) return { error: "That project no longer exists." };
  if (project.flaggedAt) return { error: "That project is already flagged." };

  await prisma.project.update({
    where: { id: project.id },
    data: {
      flaggedAt: new Date(),
      flaggedReason: parsed.data.reason ?? null,
      flaggedById: actor.id,
    },
  });

  const forwarded = await prisma.submission.findMany({
    where: { projectId: project.id, ariSubmissionId: { not: null } },
    select: { id: true, ariSubmissionId: true },
  });
  let withdrawn = 0;
  const failures: string[] = [];
  for (const submission of forwarded) {
    try {
      const { withdrawSubmissionFromAri } = await import("@/lib/ari");
      await withdrawSubmissionFromAri(submission.id);
      withdrawn += 1;
    } catch {
      failures.push(submission.id);
    }
  }

  await auditLog({
    entityType: "Project",
    entityId: project.id,
    action: "PROJECT_FLAGGED",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: {
      flaggedReason: parsed.data.reason ?? null,
      withdrawn,
      withdrawFailures: failures,
    },
    description: `Flagged project "${project.title}"${parsed.data.reason ? `: ${parsed.data.reason}` : ""}`,
  });

  revalidatePath("/admin/projects");
  revalidatePath(`/admin/projects/${project.id}`);
  revalidatePath("/admin");

  if (failures.length > 0) {
    return {
      error: `Flagged "${project.title}", but ${failures.length} submission${failures.length === 1 ? "" : "s"} could not be withdrawn from Ari. The flag still holds them from new forwards. Retry the flag later to retry the withdrawal.`,
    };
  }

  return {
    ok: `Flagged "${project.title}".${withdrawn > 0 ? ` Withdrew ${withdrawn} submission${withdrawn === 1 ? "" : "s"} from Ari.` : ""}`,
  };
}

export async function unflagProjectAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Not allowed." };
  }
  const parsed = idSchema.safeParse({ id: formData.get("id") });
  if (!parsed.success) return { error: "Invalid project." };

  const project = await prisma.project.findUnique({
    where: { id: parsed.data.id },
    select: { id: true, title: true, flaggedAt: true },
  });
  if (!project) return { error: "That project no longer exists." };
  if (!project.flaggedAt) return { error: "That project is not flagged." };

  await prisma.project.update({
    where: { id: project.id },
    data: { flaggedAt: null, flaggedReason: null, flaggedById: null },
  });

  await auditLog({
    entityType: "Project",
    entityId: project.id,
    action: "PROJECT_UNFLAGGED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: { flagged: true },
    afterValue: { flagged: false },
    description: `Cleared the flag on project "${project.title}"`,
  });

  let released = "";
  const pending = await prisma.submission.findFirst({
    where: {
      projectId: project.id,
      status: "SUBMITTED",
      ariSubmissionId: null,
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (pending) {
    const sent = await sendSubmissionToAri(pending.id);
    released = sent.ok
      ? sent.journalReview
        ? " It is back in the journal review queue."
        : " Forwarded to Ari."
      : ` Couldn't forward it yet (${sent.error}). Retry from the project card.`;
  }

  revalidatePath("/admin/projects");
  revalidatePath(`/admin/projects/${project.id}`);
  revalidatePath("/admin");
  return { ok: `Cleared the flag on "${project.title}".${released}` };
}

export async function retryAriSendAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Not allowed." };
  }
  const parsed = idSchema.safeParse({ id: formData.get("submissionId") });
  if (!parsed.success) return { error: "Invalid submission." };

  const submission = await prisma.submission.findUnique({
    where: { id: parsed.data.id },
    select: { id: true, title: true, status: true, projectId: true },
  });
  if (!submission) return { error: "That submission no longer exists." };

  const sent = await sendSubmissionToAri(submission.id);

  await auditLog({
    entityType: "Submission",
    entityId: submission.id,
    action: "SUBMISSION_ARI_SEND_RETRIED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: { status: submission.status },
    afterValue: {
      sent: sent.ok,
      ariId: sent.ok ? sent.ariId : null,
      updated: sent.ok ? (sent.updated ?? false) : null,
      duplicate: sent.ok ? (sent.duplicate ?? false) : null,
      error: sent.ok ? null : sent.error,
    },
    description: sent.ok
      ? sent.journalReview
        ? `Submission "${submission.title}" is reviewed on Embassy, so nothing was sent to Ari`
        : `Re-sent submission "${submission.title}" to Ari`
      : `Retry of the Ari forward for "${submission.title}" failed: ${sent.error}`,
  });

  revalidatePath("/admin/projects");
  if (submission.projectId)
    revalidatePath(`/admin/projects/${submission.projectId}`);

  if (!sent.ok) return { error: sent.error };
  if (sent.journalReview) {
    return {
      ok: `"${submission.title}" shipped on a journal alone, so it is reviewed in the journal review queue, not Ari.`,
    };
  }
  return {
    ok: `Re-sent "${submission.title}" to Ari${sent.duplicate ? " (Ari already had this ship)" : ""}. It awards no credits. That is the webhook's job.`,
  };
}

type PushableSubmission = {
  id: string;
  title: string;
  status: string;
  projectId: string | null;
  unifiedAirtableRecordId: string | null;
};

async function pushUnifiedWithAudit(
  actorId: string,
  submission: PushableSubmission,
): Promise<UnifiedPushResult> {
  const result = await pushFinalSubmission(submission.id);

  await auditLog({
    entityType: "Submission",
    entityId: submission.id,
    action: "SUBMISSION_UNIFIED_PUSH_RETRIED",
    actor: actorId,
    actorType: "ADMIN",
    beforeValue: {
      status: submission.status,
      unifiedAirtableRecordId: submission.unifiedAirtableRecordId,
    },
    afterValue: {
      pushed: result.ok,
      recordId: result.ok ? result.recordId : null,
      updated: result.ok ? result.updated : null,
      replacedRecordId: result.ok ? (result.replacedRecordId ?? null) : null,
      error: result.ok ? null : result.error,
    },
    description: result.ok
      ? `Pushed submission "${submission.title}" to Unified (record ${result.recordId}${result.updated ? ", updated existing" : ""}${result.replacedRecordId ? `, replacing missing record ${result.replacedRecordId}` : ""})`
      : `Unified push retry for "${submission.title}" failed: ${result.error}`,
  });

  return result;
}

export async function pushToUnifiedAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Not allowed." };
  }
  const parsed = idSchema.safeParse({ id: formData.get("submissionId") });
  if (!parsed.success) return { error: "Invalid submission." };

  if (!isUnifiedEnabled()) {
    return {
      error:
        "Unified handoff is not configured (FEATURE_UNIFIED / UNIFIED_AIRTABLE_API_KEY / UNIFIED_AIRTABLE_BASE_ID).",
    };
  }

  const submission = await prisma.submission.findUnique({
    where: { id: parsed.data.id },
    select: {
      id: true,
      title: true,
      status: true,
      projectId: true,
      unifiedAirtableRecordId: true,
    },
  });
  if (!submission) return { error: "That submission no longer exists." };

  const result = await pushUnifiedWithAudit(actor.id, submission);

  revalidatePath("/admin/projects");
  if (submission.projectId)
    revalidatePath(`/admin/projects/${submission.projectId}`);

  if (!result.ok) return { error: result.error };
  return {
    ok: `Pushed "${submission.title}" to Unified as record ${result.recordId}${result.updated ? " (updated the existing record)" : ""}${result.replacedRecordId ? ` (Airtable no longer had record ${result.replacedRecordId}, so a new one was created)` : ""}.`,
  };
}

const UNIFIED_RETRY_BATCH_SIZE = 5;

export type UnifiedRetryBatch =
  | { ok: false; error: string }
  | {
      ok: true;
      pushed: number;
      failed: number;
      failures: Array<{ id: string; title: string; error: string }>;
      nextCursor: string | null;
      hasMore: boolean;
    };

export async function pushPendingUnifiedBatchAction(
  cursor: string | null,
): Promise<UnifiedRetryBatch> {
  let actor;
  try {
    actor = await requireAdmin(RATE_LIMITS.adminBulk);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Not allowed." };
  }

  if (!isUnifiedEnabled()) {
    return {
      ok: false,
      error:
        "Unified handoff is not configured (FEATURE_UNIFIED / UNIFIED_AIRTABLE_API_KEY / UNIFIED_AIRTABLE_BASE_ID).",
    };
  }

  const rows = await prisma.submission.findMany({
    where: {
      ...PENDING_UNIFIED_WHERE,
      ...(cursor ? { id: { gt: cursor } } : {}),
    },
    orderBy: { id: "asc" },
    take: UNIFIED_RETRY_BATCH_SIZE,
    select: {
      id: true,
      title: true,
      status: true,
      projectId: true,
      unifiedAirtableRecordId: true,
    },
  });

  let pushed = 0;
  const failures: Array<{ id: string; title: string; error: string }> = [];
  const projectIds = new Set<string>();

  for (const row of rows) {
    if (row.projectId) projectIds.add(row.projectId);
    try {
      const result = await pushUnifiedWithAudit(actor.id, row);
      if (result.ok) {
        pushed += 1;
      } else {
        failures.push({ id: row.id, title: row.title, error: result.error });
      }
    } catch (e) {
      failures.push({
        id: row.id,
        title: row.title,
        error: e instanceof Error ? e.message : "The push stopped unexpectedly.",
      });
    }
  }

  revalidatePath("/admin");
  revalidatePath("/admin/projects");
  for (const projectId of projectIds) {
    revalidatePath(`/admin/projects/${projectId}`);
  }
  if (rows.length > 0) revalidatePath("/me");

  return {
    ok: true,
    pushed,
    failed: failures.length,
    failures,
    nextCursor: rows[rows.length - 1]?.id ?? null,
    hasMore: rows.length === UNIFIED_RETRY_BATCH_SIZE,
  };
}

const statusSchema = z.object({
  submissionId: z.string().min(1),
  status: z.enum(["DRAFT", "SUBMITTED", "REJECTED", "ACCEPTED"]),
  reason: reviewReasonSchema,
});

export async function setSubmissionStatusAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Not allowed." };
  }
  const parsed = statusSchema.safeParse({
    submissionId: formData.get("submissionId"),
    status: formData.get("status"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid status." };
  }

  const existing = await prisma.submission.findUnique({
    where: { id: parsed.data.submissionId },
    select: {
      id: true,
      status: true,
      title: true,
      creditsAwarded: true,
      projectId: true,
    },
  });
  if (!existing) return { error: "That submission no longer exists." };
  if (existing.status === parsed.data.status) {
    return { error: `Already ${parsed.data.status}.` };
  }
  if (existing.creditsAwarded !== null && parsed.data.status !== "ACCEPTED") {
    return {
      error:
        "This submission has already awarded credits. Reversing those is a credits adjustment, not a status change.",
    };
  }

  if (!isAdminSettableStatus(parsed.data.status)) {
    return {
      error:
        "ACCEPTED is not a status you can set. Approval has to come from Ari. " +
        "If Ari has approved it, the webhook will settle it, or run: bun run settle:approved " +
        `${parsed.data.submissionId}. If Ari has NOT approved it, set it to SUBMITTED or REJECTED.`,
    };
  }

  await prisma.submission.update({
    where: { id: existing.id },
    data: {
      status: parsed.data.status,
      reviewedAt: new Date(),
      reviewedById: actor.id,
      reviewReason: parsed.data.reason,
      ariDecision: null,
      ariSendError: null,
    },
  });

  await auditLog({
    entityType: "Submission",
    entityId: existing.id,
    action: "SUBMISSION_STATUS_CHANGED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: { status: existing.status },
    afterValue: { status: parsed.data.status, reason: parsed.data.reason },
    description: `Submission "${existing.title}": ${existing.status} → ${parsed.data.status}: ${parsed.data.reason}`,
  });

  revalidatePath("/admin/projects");
  if (existing.projectId)
    revalidatePath(`/admin/projects/${existing.projectId}`);
  // best-effort DM; a Slack outage must not fail the committed override.
  await notifyMakerOfReview(existing.id);
  return { ok: `"${existing.title}" is now ${parsed.data.status}.` };
}

const fraudReviewSchema = z.object({ submissionId: z.string().min(1) });

export async function markFraudReviewAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Not allowed." };
  }
  const parsed = fraudReviewSchema.safeParse({
    submissionId: formData.get("submissionId"),
  });
  if (!parsed.success) return { error: "Invalid submission." };

  const existing = await prisma.submission.findUnique({
    where: { id: parsed.data.submissionId },
    select: {
      id: true,
      status: true,
      title: true,
      creditsAwarded: true,
      projectId: true,
      project: { select: { title: true } },
    },
  });
  if (!existing) return { error: "That submission no longer exists." };
  if (existing.status === "FRAUD_REVIEW") {
    return { error: "That submission is already in fraud review." };
  }
  if (existing.status !== "SUBMITTED" || existing.creditsAwarded !== null) {
    return {
      error: `Only a submission awaiting review can move to fraud review. This one is ${existing.status}.`,
    };
  }

  const title = existing.project?.title ?? existing.title;
  const message = fraudReviewMessage(title, `${getBaseUrl()}/me/shop`);

  await prisma.submission.update({
    where: { id: existing.id },
    data: {
      status: "FRAUD_REVIEW",
      reviewedAt: new Date(),
      reviewedById: actor.id,
      reviewReason: message,
    },
  });

  await auditLog({
    entityType: "Submission",
    entityId: existing.id,
    action: "SUBMISSION_FRAUD_REVIEW",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: { status: existing.status },
    afterValue: { status: "FRAUD_REVIEW" },
    description: `Moved submission "${title}" to fraud review: ${existing.status} → FRAUD_REVIEW`,
  });

  revalidatePath("/admin/projects");
  if (existing.projectId)
    revalidatePath(`/admin/projects/${existing.projectId}`);
  revalidatePath("/me");
  await notifyMakerOfFraudReview(existing.id);
  return {
    ok: `"${title}" is in fraud review. The message is on the maker's dashboard too.`,
  };
}

export async function recheckDoubleDipAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Not allowed." };
  }
  const parsed = idSchema.safeParse({ id: formData.get("id") });
  if (!parsed.success) return { error: "Invalid project." };

  const project = await prisma.project.findUnique({
    where: { id: parsed.data.id },
    select: { id: true, title: true, githubUrl: true, demoUrl: true },
  });
  if (!project) return { error: "That project no longer exists." };

  const matches = await findDoubleDip({
    codeUrl: project.githubUrl,
    demoUrl: project.demoUrl,
  });
  const [dip] = matches;
  await prisma.project.update({
    where: { id: project.id },
    data: {
      doubleDipYsws: dip?.ysws ?? null,
      doubleDipMatchedOn: dip?.matchedOn ?? null,
      doubleDipCheckedAt: new Date(),
    },
  });

  await auditLog({
    entityType: "Project",
    entityId: project.id,
    action: "DOUBLE_DIP_RECHECKED",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: { ysws: dip?.ysws ?? null, matchedOn: dip?.matchedOn ?? null },
    description: dip
      ? `Double-dip match on "${project.title}" via ${dip.matchedOn}: ${dip.ysws}`
      : `No double-dip match for "${project.title}"`,
  });

  revalidatePath(`/admin/projects/${project.id}`);
  return {
    ok: dip
      ? `Matches an approved ${dip.ysws ?? "other YSWS"} entry (${dip.matchedOn}).`
      : "No match in other YSWS programmes.",
  };
}

const rosterSchema = z.object({
  projectId: z.string().min(1),
  userId: z.string().min(1),
});

async function rosterUser(projectId: string, userId: string) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, title: true, userId: true },
  });
  if (!project) return { error: "That project no longer exists." as const };
  const member = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
    select: { role: true },
  });
  return { project, member };
}

const revertSchema = z.object({
  submissionId: z.string().min(1),
  reason: reviewReasonSchema,
  reverseCredits: z.string().optional(),
  removeUnified: z.string().optional(),
});

export async function revertSubmissionToAriAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Not allowed." };
  }
  const parsed = revertSchema.safeParse({
    submissionId: formData.get("submissionId"),
    reason: formData.get("reason"),
    reverseCredits: formData.get("reverseCredits") ?? undefined,
    removeUnified: formData.get("removeUnified") ?? undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid submission." };
  }

  const reverseCredits = parsed.data.reverseCredits === "1";
  const removeUnified = parsed.data.removeUnified === "1";

  const existing = await prisma.submission.findUnique({
    where: { id: parsed.data.submissionId },
    select: {
      id: true,
      title: true,
      userId: true,
      status: true,
      creditsAwarded: true,
      projectId: true,
      unifiedAirtableRecordId: true,
    },
  });
  if (!existing) return { error: "That submission no longer exists." };
  if (existing.status !== "ACCEPTED") {
    return {
      error: `Only an approved submission can be sent back for review. This one is ${existing.status}.`,
    };
  }

  try {
    await prisma.$transaction(
      async (tx) => {
        await lockSubmissionUser(tx, existing.userId);
        const submission = await tx.submission.findUnique({
          where: { id: existing.id },
        });
        if (!submission) throw new Error("Submission not found.");
        if (submission.status !== "ACCEPTED") {
          throw new Error(`This submission is ${submission.status}, not approved.`);
        }
        // admin may already have reversed these credits on the balance
        if (reverseCredits) {
          await reverseSubmissionCredits(tx, submission, {
            id: actor.id,
            actorType: "ADMIN",
          });
        }
        await tx.submission.update({
          where: { id: submission.id },
          data: {
            status: "SUBMITTED",
            creditsAwarded: null,
            ariPhase: null,
            ariDecision: null,
            ariSubmissionId: null,
            ariApprovedHours: null,
            ariFraudVerdict: null,
            ariFraudTrustScore: null,
            ariFraudCheckedAt: null,
            ariFraudChecks: Prisma.JsonNull,
            reviewedAt: null,
            reviewedById: null,
            reviewReason: parsed.data.reason,
            ariSendError: null,
          },
        });
      },
      { isolationLevel: "ReadCommitted" },
    );
  } catch (e) {
    return {
      error:
        e instanceof Error
          ? e.message
          : "Could not revert the submission. Try again.",
    };
  }

  const sent = await sendSubmissionToAri(existing.id);

  // a wrongly-created record for this approval, if any, is removed on request
  let unifiedRemoved = false;
  let unifiedError: string | null = null;
  if (removeUnified && existing.unifiedAirtableRecordId) {
    const { removeFromUnified } = await import("@/lib/unified");
    const result = await removeFromUnified(existing.id);
    unifiedRemoved = result.ok && result.removed;
    unifiedError = result.ok ? null : result.error;
  }

  await auditLog({
    entityType: "Submission",
    entityId: existing.id,
    action: "SUBMISSION_REVERTED_TO_REVIEW",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: {
      status: existing.status,
      creditsAwarded: existing.creditsAwarded,
      unifiedAirtableRecordId: existing.unifiedAirtableRecordId,
    },
    afterValue: {
      status: "SUBMITTED",
      creditsAwarded: null,
      reason: parsed.data.reason,
      creditsReversed: reverseCredits,
      unifiedRemoved,
      unifiedRemoveError: unifiedError,
      reSent: sent.ok,
      ariId: sent.ok ? sent.ariId : null,
      sendError: sent.ok ? null : sent.error,
    },
    description: `Reverted submission "${existing.title}" to review${
      reverseCredits ? " and reversed its credits" : " (credits already handled)"
    }${unifiedRemoved ? " and removed its Unified record" : ""}`,
  });

  revalidatePath("/admin/projects");
  if (existing.projectId)
    revalidatePath(`/admin/projects/${existing.projectId}`);
  revalidatePath("/me");

  // best-effort DM; a Slack outage must not fail the committed revert.
  await notifyMakerOfRevert(existing.id);

  const creditsNote = reverseCredits
    ? "Its credits were reversed."
    : "Its credits were left alone (you marked them as already handled).";
  let unifiedNote = "";
  if (unifiedRemoved) {
    unifiedNote = " The wrong Unified/Airtable record was removed.";
  } else if (existing.unifiedAirtableRecordId) {
    unifiedNote =
      removeUnified && unifiedError
        ? ` Its Unified record could not be removed (${unifiedError}).`
        : " Its Unified/Airtable record was left in place.";
  }

  if (!sent.ok) {
    return {
      error:
        `Reverted "${existing.title}" to SUBMITTED. ${creditsNote}${unifiedNote} ` +
        `The re-send to Ari failed: ${sent.error}. Retry the forward from the project card.`,
    };
  }
  return {
    ok: `"${existing.title}" is back in review and re-sent to Ari. ${creditsNote}${unifiedNote} The maker got a DM.`,
  };
}

export async function adminRemoveMemberAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Not allowed." };
  }
  const parsed = rosterSchema.safeParse({
    projectId: formData.get("projectId"),
    userId: formData.get("userId"),
  });
  if (!parsed.success) return { error: "Invalid team member." };

  const { project, member } = await rosterUser(
    parsed.data.projectId,
    parsed.data.userId,
  );
  if (!project || !member)
    return { error: "That team member no longer exists." };
  if (member.role === "OWNER") {
    return { error: "The owner can't be removed. Reassign the owner first." };
  }

  const inflight = await prisma.submission.findFirst({
    where: {
      projectId: project.id,
      userId: parsed.data.userId,
      OR: [{ status: { not: "REJECTED" } }, { creditsAwarded: { not: null } }],
    },
    select: { id: true },
  });
  if (inflight) {
    return {
      error:
        "That person has a submission in flight. Reject or settle it before removing them from the team.",
    };
  }

  await prisma.projectMember.delete({
    where: {
      projectId_userId: { projectId: project.id, userId: parsed.data.userId },
    },
  });

  await auditLog({
    entityType: "Project",
    entityId: project.id,
    action: "PROJECT_MEMBER_REMOVED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: { userId: parsed.data.userId, role: member.role },
    afterValue: {},
    description: `Removed a member from "${project.title}" (${parsed.data.userId})`,
  });

  revalidatePath(`/admin/projects/${project.id}`);
  return { ok: "Removed that member from the team." };
}

export async function adminReassignOwnerAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Not allowed." };
  }
  const parsed = rosterSchema.safeParse({
    projectId: formData.get("projectId"),
    userId: formData.get("userId"),
  });
  if (!parsed.success) return { error: "Invalid team member." };

  const { project, member } = await rosterUser(
    parsed.data.projectId,
    parsed.data.userId,
  );
  if (!project || !member)
    return { error: "That team member no longer exists." };
  if (member.role === "OWNER")
    return { error: "That person is already the owner." };

  await prisma.$transaction([
    prisma.projectMember.updateMany({
      where: { projectId: project.id },
      data: { role: "COLLABORATOR" },
    }),
    prisma.projectMember.update({
      where: {
        projectId_userId: { projectId: project.id, userId: parsed.data.userId },
      },
      data: { role: "OWNER" },
    }),
    prisma.project.update({
      where: { id: project.id },
      data: { userId: parsed.data.userId },
    }),
  ]);

  await auditLog({
    entityType: "Project",
    entityId: project.id,
    action: "PROJECT_OWNER_REASSIGNED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: { ownerId: project.userId },
    afterValue: { ownerId: parsed.data.userId },
    description: `Reassigned ownership of "${project.title}" from ${project.userId} to ${parsed.data.userId}`,
  });

  revalidatePath(`/admin/projects/${project.id}`);
  return {
    ok: "Team ownership reassigned. The project now lists the new owner.",
  };
}

const teammateHoursPrefix = "teammateHours.";

export async function decideJournalReviewAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Not allowed." };
  }
  const parsed = idSchema.safeParse({ id: formData.get("submissionId") });
  if (!parsed.success) return { error: "Invalid submission." };

  const text = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : undefined;
  };
  const teammateHours: Record<string, string> = {};
  for (const [name, value] of formData.entries()) {
    if (name.startsWith(teammateHoursPrefix) && typeof value === "string") {
      teammateHours[name.slice(teammateHoursPrefix.length)] = value;
    }
  }

  const result = await decideJournalReview(actor.id, parsed.data.id, {
    kind: text("decision") ?? "",
    approvedHours: text("approvedHours"),
    hoursReasoning: text("hoursReasoning"),
    technicalFeatures: text("technicalFeatures"),
    deflationReason: text("deflationReason"),
    noteToMaker: text("noteToMaker"),
    teammateHours,
  });

  revalidatePath("/admin/journals");
  revalidatePath(`/admin/journals/${parsed.data.id}`);
  revalidatePath("/admin/projects");
  revalidatePath("/admin");
  revalidatePath("/me");
  return result.ok ? { ok: result.message } : { error: result.error };
}
