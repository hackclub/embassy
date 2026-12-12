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
  isUnifiedEnabled,
  PENDING_UNIFIED_WHERE,
  type UnifiedPushResult,
} from "@/lib/unified";
import { findDoubleDip } from "@/lib/double-dip";
import { decideJournalReview } from "@/lib/services/journalReview.service";
import { ProjectAdminError } from "@/lib/services/adminProjects.service";
import {
  pushSubmissionToUnified,
  resendSubmission,
  type PushableSubmission,
} from "@/lib/services/adminSubmissions.service";
import { adminServiceActor } from "@/lib/services/serviceActor";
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
