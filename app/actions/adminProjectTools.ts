"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import { auditLog } from "@/lib/audit";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";
import {
  sendSubmissionToReview,
  withdrawSubmissionFromReview,
} from "@/lib/review";
import { closeMembershipLeftovers } from "@/lib/project-member-cleanup";
import { ARI_PENDING_PHASES } from "@/lib/ari-phases";
import type { AdminFormState } from "./admin";

const toolsPath = "/admin/projectTools";

async function requireAdmin() {
  const actor = await getCurrentUserWithRole();
  if (!actor) throw new Error("Sign in to continue.");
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

const projectSchema = z.object({ projectId: z.string().min(1) });

const rosterSchema = z.object({
  projectId: z.string().min(1),
  userId: z.string().min(1),
});

async function rosterUser(projectId: string, userId: string) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, title: true, userId: true },
  });
  if (!project) return { project: null, member: null };
  const member = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
    select: { role: true },
  });
  return { project, member };
}

function revalidateProject(projectId: string) {
  revalidatePath(toolsPath);
  revalidatePath(`/admin/projects/${projectId}`);
  revalidatePath("/me/projects");
}

export async function sendProjectAsTeamAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Not allowed." };
  }
  const parsed = projectSchema.safeParse({
    projectId: formData.get("projectId"),
  });
  if (!parsed.success) return { error: "Invalid project." };

  const project = await prisma.project.findUnique({
    where: { id: parsed.data.projectId },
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

  revalidateProject(project.id);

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
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Not allowed." };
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
  if (!project || !member) {
    return { error: "That team member no longer exists." };
  }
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

  await prisma.$transaction(async (tx) => {
    await tx.projectMember.delete({
      where: {
        projectId_userId: { projectId: project.id, userId: parsed.data.userId },
      },
    });
    await closeMembershipLeftovers(tx, project.id, parsed.data.userId);
    await auditLog(
      {
        entityType: "Project",
        entityId: project.id,
        action: "PROJECT_MEMBER_REMOVED",
        actor: actor.id,
        actorType: "ADMIN",
        beforeValue: { userId: parsed.data.userId, role: member.role },
        afterValue: {},
        description: `Removed a member from "${project.title}" (${parsed.data.userId})`,
      },
      tx,
    );
  });

  revalidateProject(project.id);
  return { ok: "Removed that member from the team." };
}

export async function adminReassignOwnerAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  let actor;
  try {
    actor = await requireAdmin();
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Not allowed." };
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
  if (!project || !member) {
    return { error: "That team member no longer exists." };
  }
  if (member.role === "OWNER") {
    return { error: "That person is already the owner." };
  }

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

  revalidateProject(project.id);
  return {
    ok: "Team ownership reassigned. The project now lists the new owner.",
  };
}
