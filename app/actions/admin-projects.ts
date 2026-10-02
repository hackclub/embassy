"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { auditLog } from "@/lib/audit";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";
import { sendSubmissionToAri } from "@/lib/ari";
import { findDoubleDip } from "@/lib/double-dip";
import type { AdminFormState } from "./admin";

// Flag/hold, status overrides, and a manual double-dip re-check.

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

const statusSchema = z.object({
  submissionId: z.string().min(1),
  status: z.enum(["DRAFT", "SUBMITTED", "REJECTED", "ACCEPTED"]),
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

  await prisma.submission.update({
    where: { id: existing.id },
    data: {
      status: parsed.data.status,
      reviewedAt: new Date(),
      reviewedById: null,
      reviewReason: `Status set to ${parsed.data.status} by an admin.`,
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
    afterValue: { status: parsed.data.status },
    description: `Submission "${existing.title}": ${existing.status} → ${parsed.data.status}`,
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