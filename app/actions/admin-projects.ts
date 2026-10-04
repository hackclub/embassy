"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { auditLog } from "@/lib/audit";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";
import { sendSubmissionToAri } from "@/lib/ari";
import { isUnifiedEnabled, pushFinalSubmission } from "@/lib/unified";
import { findDoubleDip } from "@/lib/double-dip";
import { isAdminSettableStatus, reviewReasonSchema } from "@/lib/services/admin-attention";
import type { AdminFormState } from "./admin";

// Flag/hold, status overrides, a manual double-dip re-check, and the two
// retries that used to require a shell on the box.

async function requireAdmin() {
  const actor = await getCurrentUserWithRole();
  if (!actor) redirect("/api/auth/signin?callbackUrl=/admin/projects");
  if (!hasRole(actor.role, "ADMIN")) {
    throw new Error("Admins and superadmins can manage projects.");
  }
  const quota = await rateLimitIdentifier(
    `user:${actor.id}`,
    RATE_LIMITS.adminWrite,
  );
  if (!quota.allowed) throw new Error("Too many attempts. Try again later.");
  return actor;
}

const idSchema = z.object({ id: z.string().min(1) });

const flagSchema = z.object({
  id: z.string().min(1),
  reason: z.string().trim().max(500, "Reason is too long").optional(),
});

/** Flags a project. No Submission status changes: the maker's pending
 * submission stays undecided until the flag is cleared. Anything already in
 * Ari is withdrawn. */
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
    // Isolated: one failure must not abort the rest, nor skip the audit log.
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

  // The flag is already live at this point, on both the success and the
  // partial-failure path. Revalidating only below the failure branch left the
  // admin looking at a list that still showed the project as unflagged,
  // immediately after flagging it.
  revalidatePath("/admin/projects");
  revalidatePath(`/admin/projects/${project.id}`);
  revalidatePath("/admin");

  if (failures.length > 0) {
    return {
      error: `Flagged "${project.title}", but ${failures.length} submission${failures.length === 1 ? "" : "s"} could not be withdrawn from Ari. The flag still holds them from new forwards — retry the flag later to retry the withdrawal.`,
    };
  }

  return {
    ok: `Flagged "${project.title}".${withdrawn > 0 ? ` Withdrew ${withdrawn} submission${withdrawn === 1 ? "" : "s"} from Ari.` : ""}`,
  };
}

/** Clears a flag, forwarding a held submission that never reached Ari. */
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

  // Failures are reported, not swallowed — the flag is cleared either way.
  let released = "";
  const pending = await prisma.submission.findFirst({
    where: { projectId: project.id, status: "SUBMITTED", ariSubmissionId: null },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (pending) {
    const sent = await sendSubmissionToAri(pending.id);
    released = sent.ok
      ? " Forwarded to Ari."
      : ` Couldn't forward it yet (${sent.error}) — retry from the project card.`;
  }

  revalidatePath("/admin/projects");
  revalidatePath(`/admin/projects/${project.id}`);
  revalidatePath("/admin");
  return { ok: `Cleared the flag on "${project.title}".${released}` };
}

/**
 * Re-sends a submission to Ari after a failed forward.
 *
 * The gate is the hold check inside `sendSubmissionToAri` itself, not one
 * repeated here: that function refuses a flagged project, an already-decided
 * ship and a non-pending submission, and it is the same path submit and the
 * hourly cron take. It awards no credits — only the webhook does that.
 *
 * This exists because `flagProjectAction` tells the admin to retry, and
 * `unflagProjectAction` tells them to retry "from the project card", and until
 * now neither pointed at anything.
 */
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

  // Audited on both outcomes: a refused retry is exactly the thing an admin
  // needs to be able to find later.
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
      ? `Re-sent submission "${submission.title}" to Ari`
      : `Retry of the Ari forward for "${submission.title}" failed: ${sent.error}`,
  });

  revalidatePath("/admin/projects");
  if (submission.projectId) revalidatePath(`/admin/projects/${submission.projectId}`);

  if (!sent.ok) return { error: sent.error };
  return {
    ok: `Re-sent "${submission.title}" to Ari${sent.duplicate ? " (Ari already had this ship)" : ""}. It awards no credits — that is the webhook's job.`,
  };
}

/**
 * Re-runs the Unified push for one submission from the panel instead of
 * `bun run push:unified <id>` on the box.
 *
 * `pushFinalSubmission` owns every validation and the idempotency claim, and
 * nothing here weakens or duplicates it: the action is admin-gated, rate
 * limited, audited, and then calls the same function the script calls.
 */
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

  // Same message the CLI prints, so the admin is not told "not configured" and
  // then handed a stack trace. Checked before the query: no point reading a row
  // that cannot be pushed.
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

  const result = await pushFinalSubmission(submission.id);

  await auditLog({
    entityType: "Submission",
    entityId: submission.id,
    action: "SUBMISSION_UNIFIED_PUSH_RETRIED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: {
      status: submission.status,
      unifiedAirtableRecordId: submission.unifiedAirtableRecordId,
    },
    afterValue: {
      pushed: result.ok,
      recordId: result.ok ? result.recordId : null,
      updated: result.ok ? result.updated : null,
      error: result.ok ? null : result.error,
    },
    description: result.ok
      ? `Pushed submission "${submission.title}" to Unified (record ${result.recordId}${result.updated ? ", updated existing" : ""})`
      : `Unified push retry for "${submission.title}" failed: ${result.error}`,
  });

  revalidatePath("/admin/projects");
  if (submission.projectId) revalidatePath(`/admin/projects/${submission.projectId}`);

  // `result.error` is the validation message from `buildUnifiedFields` or the
  // claim/Airtable failure — it is already written to `unifiedError` and
  // rendered on this page, so returning it is surfacing it, not adding a
  // second copy.
  if (!result.ok) return { error: result.error };
  return {
    ok: `Pushed "${submission.title}" to Unified as record ${result.recordId}${result.updated ? " (updated the existing record)." : "."}`,
  };
}

const statusSchema = z.object({
  submissionId: z.string().min(1),
  // ACCEPTED is parsed but then refused by isAdminSettableStatus below, so the
  // admin gets "approval has to come from Ari" rather than a bare schema error.
  status: z.enum(["DRAFT", "SUBMITTED", "REJECTED", "ACCEPTED"]),
  // R10: an admin-authored status lands in `reviewReason`, which is the field
  // the maker reads. The rule itself lives in lib/services/admin-attention.ts
  // so it is unit-testable — a `"use server"` module cannot export a non-async
  // value, so a schema declared here could not be imported by a test.
  reason: reviewReasonSchema,
});

/** Status override. Does not touch credits — awarding is Ari's job. */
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
        "This submission has already awarded credits — reversing those is a credits adjustment, not a status change.",
    };
  }

  // ACCEPTED is not an admin's to write.
  //
  // Credits are the payout, so this is the difference between "an admin tidied
  // up a status" and "an admin minted money". An override that wrote ACCEPTED
  // directly produced a row with no Ari decision behind it — `ariDecision: null`,
  // which the next line below then set explicitly. Nothing refused it.
  //
  // It did not reach Unified, because `pushFinalSubmission` independently requires
  // an Ari approval and I added that check earlier today. But the row still read
  // as accepted in the admin panel, it still blocked the real webhook path
  // (`review.approved` returns early when `status === "ACCEPTED"`), and it left
  // the project permanently unsettleable: `scripts/settle-approved.ts` refuses
  // unless the row is SUBMITTED. So the override could strand a genuinely approved
  // project with no route to a payout.
  //
  // Ari is the middleman. Approval arrives on its webhook, or through
  // settle-approved, which asks Ari directly. Every other status stays available
  // to an admin, because holding a submission back is a judgement call and
  // approving one is not.
  if (!isAdminSettableStatus(parsed.data.status)) {
    return {
      error:
        "ACCEPTED is not a status you can set — approval has to come from Ari. " +
        "If Ari has approved it, the webhook will settle it, or run: bun run settle:approved " +
        `${parsed.data.submissionId}. If Ari has NOT approved it, set it to SUBMITTED or REJECTED.`,
    };
  }

  await prisma.submission.update({
    where: { id: existing.id },
    data: {
      status: parsed.data.status,
      reviewedAt: new Date(),
      // The maker-facing reason is the admin's own words, and the actor goes in
      // the machine-readable column rather than being discarded into prose.
      reviewedById: actor.id,
      reviewReason: parsed.data.reason,
      // Stops a stale Ari webhook re-deciding this.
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
    // The reason is in the audit row too: "who flipped this and on what grounds"
    // is the question an audit is for.
    afterValue: { status: parsed.data.status, reason: parsed.data.reason },
    description: `Submission "${existing.title}": ${existing.status} → ${parsed.data.status} — ${parsed.data.reason}`,
  });

  revalidatePath("/admin/projects");
  if (existing.projectId) revalidatePath(`/admin/projects/${existing.projectId}`);
  return { ok: `"${existing.title}" is now ${parsed.data.status}.` };
}

/** Re-runs the double-dip check for one project and stores the result. */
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