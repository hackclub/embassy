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
import {
  sendSubmissionToReview,
  withdrawSubmissionFromReview,
} from "@/lib/review";
import { markProjectPermanentlyRejected } from "@/lib/permanent-rejection";
import { ARI_PENDING_PHASES } from "@/lib/ari-phases";
import { awaitingReviewStatuses } from "@/lib/submission-status";
import {
  isUnifiedEnabled,
  PENDING_UNIFIED_WHERE,
  pushFinalSubmission,
  type UnifiedPushResult,
} from "@/lib/unified";
import { findDoubleDip } from "@/lib/double-dip";
import {
  isAdminSettableStatus,
  reviewReasonSchema,
} from "@/lib/services/admin-attention";
import {
  notifyMakerOfReview,
  notifyMakerOfRevert,
} from "@/lib/services/review-notify.service";
import {
  lockSubmissionUser,
  reverseSubmissionCredits,
} from "@/lib/submission-accounting";
import { decideJournalReview } from "@/lib/services/journalReview.service";
import {
  flagProject,
  liftPermanentRejection,
  permanentlyRejectProject,
  ProjectAdminError,
  unflagProject,
} from "@/lib/services/adminProjects.service";
import {
  pushOneSubmissionToUnified,
  pushSubmissionToUnified,
  resendSubmission,
  revertSubmission,
  setSubmissionStatus,
  type PushableSubmission,
} from "@/lib/services/adminSubmissions.service";
import { adminServiceActor } from "@/lib/services/serviceActor";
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

function projectFailure(error: unknown): AdminFormState {
  if (error instanceof ProjectAdminError) return { error: error.message };
  throw error;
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

  let result;
  try {
    result = await flagProject({
      actor: adminServiceActor(actor.id),
      projectId: parsed.data.id,
      reason: parsed.data.reason,
    });
  } catch (error) {
    return projectFailure(error);
  }
  const { title, withdrawn, failures } = result;

  revalidatePath("/admin/projects");
  revalidatePath(`/admin/projects/${result.projectId}`);
  revalidatePath("/admin");

  if (failures.length > 0) {
    return {
      error: `Flagged "${title}", but ${failures.length} submission${failures.length === 1 ? "" : "s"} could not be withdrawn from Ari. The flag still holds them from new forwards. Retry the flag later to retry the withdrawal.`,
    };
  }

  return {
    ok: `Flagged "${title}".${withdrawn > 0 ? ` Withdrew ${withdrawn} submission${withdrawn === 1 ? "" : "s"} from Ari.` : ""}`,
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

  let result;
  try {
    result = await unflagProject({
      actor: adminServiceActor(actor.id),
      projectId: parsed.data.id,
    });
  } catch (error) {
    return projectFailure(error);
  }
  const { sent, title } = result;
  let released = "";
  if (sent) {
    released = sent.ok
      ? sent.journalReview
        ? " It is back in the journal review queue."
        : " Forwarded to Ari."
      : ` Couldn't forward it yet (${sent.error}). Retry from the project card.`;
  }

  revalidatePath("/admin/projects");
  revalidatePath(`/admin/projects/${result.projectId}`);
  revalidatePath("/admin");
  return { ok: `Cleared the flag on "${title}".${released}` };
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

  let result;
  try {
    result = await resendSubmission({
      actor: adminServiceActor(actor.id),
      submissionId: parsed.data.id,
    });
  } catch (error) {
    return projectFailure(error);
  }
  const { sent, submission } = result;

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

function pushUnifiedWithAudit(
  actorId: string,
  submission: PushableSubmission,
): Promise<UnifiedPushResult> {
  return pushSubmissionToUnified({
    actor: adminServiceActor(actorId),
    submission,
  });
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

  let pushed;
  try {
    pushed = await pushOneSubmissionToUnified({
      actor: adminServiceActor(actor.id),
      submissionId: parsed.data.id,
    });
  } catch (error) {
    return projectFailure(error);
  }
  const { submission, result } = pushed;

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
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Not allowed.",
    };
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
        error:
          e instanceof Error ? e.message : "The push stopped unexpectedly.",
      });
    }
  }

  revalidatePath("/admin");
  revalidatePath("/admin/projects");
  for (const projectId of projectIds) {
    revalidatePath(`/admin/projects/${projectId}`);
  }
  if (rows.length > 0) revalidatePath("/me/projects");

  return {
    ok: true,
    pushed,
    failed: failures.length,
    failures,
    nextCursor: rows[rows.length - 1]?.id ?? null,
    hasMore: rows.length === UNIFIED_RETRY_BATCH_SIZE,
  };
}

const teamShipSelect = {
  id: true,
  title: true,
  userId: true,
  status: true,
  creditsAwarded: true,
  projectId: true,
  unifiedAirtableRecordId: true,
  teamLeadSubmissionId: true,
} as const;

// a team ships as one ari review, so an admin decision on one row has to reach
// the rest or the others are stranded behind a lead that already moved
async function teamShipMates(picked: {
  id: string;
  teamLeadSubmissionId?: string | null;
}) {
  const leadId = picked.teamLeadSubmissionId ?? picked.id;
  return prisma.submission.findMany({
    where: {
      id: { not: picked.id },
      OR: [{ id: leadId }, { teamLeadSubmissionId: leadId }],
    },
    orderBy: { userId: "asc" },
    select: teamShipSelect,
  });
}

function teammateCount(count: number): string {
  if (count === 0) return "";
  return ` and ${count} teammate submission${count === 1 ? "" : "s"} on the same ship`;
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

  let result;
  try {
    result = await setSubmissionStatus({
      actor: adminServiceActor(actor.id),
      submissionId: parsed.data.submissionId,
      status: parsed.data.status,
      reason: parsed.data.reason,
    });
  } catch (error) {
    return projectFailure(error);
  }
  const { existing, changed } = result;

  revalidatePath("/admin/projects");
  if (existing.projectId)
    revalidatePath(`/admin/projects/${existing.projectId}`);
  return {
    ok: `"${existing.title}"${teammateCount(changed - 1)} is now ${parsed.data.status}.`,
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

  let result;
  try {
    result = await revertSubmission({
      actor: adminServiceActor(actor.id),
      submissionId: parsed.data.submissionId,
      reason: parsed.data.reason,
      reverseCredits,
      removeUnified,
    });
  } catch (error) {
    return projectFailure(error);
  }
  const { existing, sent, withRecord, removedRecords, unifiedError } = result;
  const unifiedRemoved = withRecord > 0 && removedRecords === withRecord;

  revalidatePath("/admin/projects");
  if (existing.projectId)
    revalidatePath(`/admin/projects/${existing.projectId}`);
  revalidatePath("/me/projects");

  const creditsNote = reverseCredits
    ? "Its credits were reversed."
    : "Its credits were left alone (you marked them as already handled).";
  let unifiedNote = "";
  if (unifiedRemoved) {
    unifiedNote = " The wrong Unified/Airtable record was removed.";
  } else if (withRecord > 0) {
    unifiedNote =
      removeUnified && unifiedError
        ? ` Its Unified record could not be removed (${unifiedError}).`
        : " Its Unified/Airtable record was left in place.";
  }

  const team = teammateCount(result.reverted - 1);
  if (!sent.ok) {
    return {
      error:
        `Reverted "${existing.title}"${team} to SUBMITTED. ${creditsNote}${unifiedNote} ` +
        `The re-send to Ari failed: ${sent.error}. Retry the forward from the project card.`,
    };
  }
  return {
    ok: `"${existing.title}"${team} is back in review and re-sent to Ari. ${creditsNote}${unifiedNote} The maker got a DM.`,
  };
}

export async function sendProjectAsTeamAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Not allowed." };
  }
  const parsed = idSchema.safeParse({ id: formData.get("projectId") });
  if (!parsed.success) return { error: "Invalid project." };

  const project = await prisma.project.findUnique({
    where: { id: parsed.data.id },
    select: { id: true, title: true, userId: true },
  });
  if (!project) return { error: "That project no longer exists." };

  const pending = await prisma.submission.findMany({
    where: { projectId: project.id, status: "SUBMITTED", creditsAwarded: null },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      userId: true,
      teamLeadSubmissionId: true,
      ariSubmissionId: true,
      ariPhase: true,
    },
  });
  if (pending.length < 2) {
    return {
      error:
        "A team ship needs at least two members with a submission awaiting review. Move the others to SUBMITTED, or send them back for review, then try again.",
    };
  }

  const lead =
    pending.find((row) => row.userId === project.userId) ?? pending[0]!;
  const teammates = pending.filter((row) => row.id !== lead.id);
  const teammateIds = teammates.map((row) => row.id);
  // ari will not take an update to a review it already closed, so a decided
  // lead goes out as a fresh ship
  const leadDecided =
    lead.ariPhase != null && !ARI_PENDING_PHASES.has(lead.ariPhase);
  const cleared = {
    ariSubmissionId: null,
    ariPhase: null,
    ariDecision: null,
    ariSendError: null,
  };

  await prisma.$transaction([
    prisma.submission.updateMany({
      where: { teamLeadSubmissionId: { in: teammateIds } },
      data: { teamLeadSubmissionId: lead.id },
    }),
    prisma.submission.updateMany({
      where: { id: { in: teammateIds } },
      data: { teamLeadSubmissionId: lead.id, ...cleared },
    }),
    prisma.submission.update({
      where: { id: lead.id },
      data: { teamLeadSubmissionId: null, ...(leadDecided ? cleared : {}) },
    }),
  ]);

  const withdrawFailures: string[] = [];
  for (const row of teammates) {
    if (!row.ariSubmissionId) continue;
    try {
      await withdrawSubmissionFromReview(row.id);
    } catch {
      withdrawFailures.push(row.id);
    }
  }

  const sent = await sendSubmissionToReview(lead.id);

  await auditLog({
    entityType: "Project",
    entityId: project.id,
    action: "PROJECT_SENT_AS_TEAM",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: {
      ships: pending.map((row) => ({
        id: row.id,
        teamLeadSubmissionId: row.teamLeadSubmissionId,
        ariSubmissionId: row.ariSubmissionId,
      })),
    },
    afterValue: {
      leadSubmissionId: lead.id,
      teammateSubmissionIds: teammateIds,
      withdrawFailures,
      sent: sent.ok,
      ariId: sent.ok ? sent.ariId : null,
      sendError: sent.ok ? null : sent.error,
    },
    description: `Joined ${pending.length} submissions of "${project.title}" into one team ship`,
  });

  revalidatePath("/admin/projects");
  revalidatePath(`/admin/projects/${project.id}`);
  revalidatePath("/me/projects");

  const withdrawNote =
    withdrawFailures.length > 0
      ? ` ${withdrawFailures.length} earlier separate review${withdrawFailures.length === 1 ? "" : "s"} could not be withdrawn from Ari, so withdraw ${withdrawFailures.length === 1 ? "it" : "them"} there by hand (${withdrawFailures.join(", ")}).`
      : "";
  if (!sent.ok) {
    return {
      error: `Joined ${pending.length} submissions into one team ship, but the send to Ari failed: ${sent.error}. Retry the forward from this page.${withdrawNote}`,
    };
  }
  if (sent.journalReview) {
    return {
      ok: `Joined ${pending.length} submissions into one team ship. It shipped on a journal alone, so it is in the journal review queue, not Ari.${withdrawNote}`,
    };
  }
  if (withdrawFailures.length > 0) {
    return {
      error: `Sent "${project.title}" to Ari as one team of ${pending.length}.${withdrawNote}`,
    };
  }
  return {
    ok: `Sent "${project.title}" to Ari as one team of ${pending.length}.`,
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
    validZine: formData.get("validZine") === "on",
  });

  revalidatePath("/admin/journals");
  revalidatePath(`/admin/journals/${parsed.data.id}`);
  revalidatePath("/admin/projects");
  revalidatePath("/admin");
  revalidatePath("/me/projects");
  return result.ok ? { ok: result.message } : { error: result.error };
}

const permanentRejectSchema = z.object({
  id: z.string().min(1),
  reason: z
    .string()
    .trim()
    .min(1, "Say why, the maker sees this.")
    .max(500, "Reason is too long"),
});

export async function permanentlyRejectProjectAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Not allowed." };
  }
  const parsed = permanentRejectSchema.safeParse({
    id: formData.get("id"),
    reason: formData.get("reason") ?? "",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid project." };
  }

  let result;
  try {
    result = await permanentlyRejectProject({
      actor: adminServiceActor(actor.id),
      projectId: parsed.data.id,
      reason: parsed.data.reason,
    });
  } catch (error) {
    return projectFailure(error);
  }
  const { title, closed, withdrawFailures } = result;

  revalidatePath("/admin/projects");
  revalidatePath(`/admin/projects/${result.projectId}`);
  revalidatePath("/admin");

  if (withdrawFailures.length > 0) {
    return {
      error: `Permanently rejected "${title}", but ${withdrawFailures.length} submission${withdrawFailures.length === 1 ? "" : "s"} could not be withdrawn from Ari. Withdraw them in Ari by hand.`,
    };
  }
  return {
    ok: `Permanently rejected "${title}".${closed > 0 ? ` Closed ${closed} waiting submission${closed === 1 ? "" : "s"}.` : ""}`,
  };
}

export async function liftPermanentRejectionAction(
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

  let result;
  try {
    result = await liftPermanentRejection({
      actor: adminServiceActor(actor.id),
      projectId: parsed.data.id,
    });
  } catch (error) {
    return projectFailure(error);
  }

  revalidatePath("/admin/projects");
  revalidatePath(`/admin/projects/${result.projectId}`);
  revalidatePath("/admin");
  return {
    ok: `Lifted the permanent rejection on "${result.title}". It can be shipped again.`,
  };
}
