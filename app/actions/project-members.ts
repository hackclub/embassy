"use server";

import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { auditLog } from "@/lib/audit";
import { hashInviteCode } from "@/lib/invite-code";
import { ProjectMembershipError, requireProjectOwner } from "@/lib/membership";
import { awaitingReviewStatuses } from "@/lib/submission-status";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";
import { closeMembershipLeftovers } from "@/lib/project-member-cleanup";

const inviteLifetimeMs = 14 * 24 * 60 * 60 * 1000;

const signInUrl = "/api/auth/signin?callbackUrl=/me";

async function actor() {
  const user = await getCurrentUserWithRole();
  if (!user) redirect(signInUrl);
  return user;
}

export type MemberActionResult = {
  error?: string;
  code?: string;
  link?: string;
  ok?: string;
  projectId?: string;
};

export async function generateInviteAction(
  projectId: string,
): Promise<MemberActionResult> {
  const user = await actor();
  try {
    await requireProjectOwner(projectId, user.id);
  } catch (error) {
    return {
      error:
        error instanceof ProjectMembershipError
          ? error.message
          : "Not allowed.",
    };
  }
  const code = randomBytes(16).toString("base64url");
  await prisma.project.update({
    where: { id: projectId },
    data: {
      inviteCode: hashInviteCode(code),
      inviteCodeRotatedAt: new Date(),
    },
  });
  await auditLog({
    entityType: "Project",
    entityId: projectId,
    action: "PROJECT_INVITE_ROTATED",
    actor: user.id,
    actorType: "RECIPIENT",
    description: "Project owner rotated the collaborator invite code",
  });
  revalidatePath("/me/projects");
  return { code, link: `/join/${code}` };
}

export async function joinProjectAction(
  formData: FormData,
): Promise<MemberActionResult> {
  const user = await actor();
  const code = String(formData.get("code") ?? "").trim();
  if (!code) return { error: "That invite link is missing." };

  const quota = await rateLimitIdentifier(
    `user:${user.id}`,
    RATE_LIMITS.projectJoin,
  );
  if (!quota.allowed)
    return { error: "Too many attempts. Try again in a bit." };

  const hashed = hashInviteCode(code);
  const project = await prisma.project.findUnique({
    where: { inviteCode: hashed, deletedAt: null },
    select: {
      id: true,
      title: true,
      userId: true,
      inviteCodeRotatedAt: true,
      permanentlyRejectedAt: true,
    },
  });
  // codes from before rotation stamps have no date and stay valid
  const inviteExpired =
    !!project?.inviteCodeRotatedAt &&
    Date.now() - project.inviteCodeRotatedAt.getTime() > inviteLifetimeMs;
  if (!project || inviteExpired)
    return { error: "That invite link isn't valid anymore." };
  const closedMessage =
    "That project has already shipped, so its team is closed.";
  if (project.permanentlyRejectedAt) return { error: closedMessage };

  try {
    const projectId = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${project.id} FOR UPDATE`;
      const existing = await tx.projectMember.findUnique({
        where: { projectId_userId: { projectId: project.id, userId: user.id } },
        select: { id: true },
      });
      if (existing) return project.id;
      const accepted = await tx.submission.findFirst({
        where: { projectId: project.id, status: "ACCEPTED" },
        select: { id: true },
      });
      if (accepted) throw new ProjectMembershipError(closedMessage);
      const memberCount = await tx.projectMember.count({
        where: { projectId: project.id },
      });
      if (memberCount >= 5)
        throw new ProjectMembershipError("That project's team is full.");
      await tx.projectMember.create({
        data: { projectId: project.id, userId: user.id, role: "COLLABORATOR" },
      });
      const joiner = await tx.user.findUnique({
        where: { id: user.id },
        select: { displayName: true },
      });
      await auditLog(
        {
          entityType: "Project",
          entityId: project.id,
          action: "PROJECT_MEMBER_JOINED",
          actor: user.id,
          actorType: "RECIPIENT",
          afterValue: { projectId: project.id, title: project.title },
          description: `${joiner?.displayName ?? user.id} joined the project team`,
        },
        tx,
      );
      return project.id;
    });
    revalidatePath("/me/projects");
    return { ok: `You joined “${project.title}”.`, projectId };
  } catch (error) {
    return {
      error:
        error instanceof ProjectMembershipError
          ? error.message
          : "Couldn't join that project. Try again.",
    };
  }
}

export async function leaveProjectAction(
  formData: FormData,
): Promise<MemberActionResult> {
  const user = await actor();
  const projectId = String(formData.get("projectId") ?? "");
  if (!projectId) return { error: "Missing project." };

  const membership = await prisma.projectMember.findUnique({
    where: {
      projectId_userId: { projectId, userId: user.id },
      project: { deletedAt: null },
    },
    select: { id: true, role: true },
  });
  if (!membership) return { ok: "You're not on that project." };
  if (membership.role === "OWNER")
    return {
      error: "The owner can't leave. Transfer the project or ask an organizer.",
    };

  let inFlightError = false;
  await prisma
    .$transaction(async (tx) => {
      const inFlight = await tx.submission.findFirst({
        where: {
          projectId,
          userId: user.id,
          status: { in: [...awaitingReviewStatuses] },
        },
        select: { id: true },
      });
      if (inFlight) {
        inFlightError = true;
        throw new ProjectMembershipError(
          "You have a submission under review. Wait for the decision before leaving.",
        );
      }
      await tx.projectMember.delete({ where: { id: membership.id } });
      await closeMembershipLeftovers(tx, projectId, user.id);
      await auditLog(
        {
          entityType: "Project",
          entityId: projectId,
          action: "PROJECT_MEMBER_LEFT",
          actor: user.id,
          actorType: "RECIPIENT",
          description: "Collaborator left the project team",
        },
        tx,
      );
    })
    .catch((error) => {
      if (error instanceof ProjectMembershipError) {
        inFlightError = true;
        return;
      }
      throw error;
    });

  if (inFlightError)
    return {
      error:
        "You have a submission under review. Wait for the decision before leaving.",
    };

  revalidatePath("/me/projects");
  return { ok: "You left the project." };
}

export async function removeMemberAction(
  formData: FormData,
): Promise<MemberActionResult> {
  const user = await actor();
  const projectId = String(formData.get("projectId") ?? "");
  const targetUserId = String(formData.get("memberUserId") ?? "");
  if (!projectId || !targetUserId) return { error: "Missing details." };

  try {
    await requireProjectOwner(projectId, user.id);
  } catch (error) {
    return {
      error:
        error instanceof ProjectMembershipError
          ? error.message
          : "Not allowed.",
    };
  }
  if (targetUserId === user.id)
    return { error: "The owner can't remove themselves here." };

  const target = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId: targetUserId } },
    select: { id: true, role: true },
  });
  if (!target) return { error: "That member isn't on the project." };
  if (target.role === "OWNER") return { error: "You can't remove the owner." };

  const inFlight = await prisma.submission.findFirst({
    where: {
      projectId,
      userId: targetUserId,
      status: { in: [...awaitingReviewStatuses] },
    },
    select: { id: true },
  });
  if (inFlight) {
    return {
      error:
        "That member has a submission under review. Resolve it before removing them.",
    };
  }

  await prisma.$transaction(async (tx) => {
    await tx.projectMember.delete({ where: { id: target.id } });
    await closeMembershipLeftovers(tx, projectId, targetUserId);
    await auditLog(
      {
        entityType: "Project",
        entityId: projectId,
        action: "PROJECT_MEMBER_REMOVED",
        actor: user.id,
        actorType: "RECIPIENT",
        afterValue: { memberUserId: targetUserId },
        description: "Project owner removed a collaborator",
      },
      tx,
    );
  });
  revalidatePath("/me/projects");
  return { ok: "Member removed." };
}
