import { prisma } from "@/lib/prisma";
import { auditLog } from "@/lib/audit";
import {
  sendSubmissionToReview,
  withdrawSubmissionFromReview,
} from "@/lib/review";
import { markProjectPermanentlyRejected } from "@/lib/permanent-rejection";
import { awaitingReviewStatuses } from "@/lib/submission-status";
import { expireExplore } from "@/lib/exploreCache";
import { notifyMakerOfReview } from "@/lib/services/review-notify.service";
import { withAuditExtra, type ServiceActor } from "@/lib/services/serviceActor";

export type ProjectAdminErrorKind = "invalid" | "conflict" | "notFound";
export class ProjectAdminError extends Error {
  constructor(
    message: string,
    readonly kind: ProjectAdminErrorKind = "conflict",
  ) {
    super(message);
  }
}

async function loadProject(projectId: string) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      id: true,
      title: true,
      flaggedAt: true,
      permanentlyRejectedAt: true,
      permanentlyRejectedReason: true,
    },
  });
  if (!project) {
    throw new ProjectAdminError("That project no longer exists.", "notFound");
  }
  return project;
}

export async function flagProject(input: {
  actor: ServiceActor;
  projectId: string;
  reason?: string;
}) {
  const { actor } = input;
  const project = await loadProject(input.projectId);
  if (project.flaggedAt) {
    throw new ProjectAdminError("That project is already flagged.");
  }
  await prisma.project.update({
    where: { id: project.id },
    data: {
      flaggedAt: new Date(),
      flaggedReason: input.reason ?? null,
      flaggedById: actor.userId,
    },
  });
  expireExplore();

  const forwarded = await prisma.submission.findMany({
    where: { projectId: project.id, ariSubmissionId: { not: null } },
    select: { id: true, ariSubmissionId: true },
  });
  let withdrawn = 0;
  const failures: string[] = [];
  for (const submission of forwarded) {
    try {
      await withdrawSubmissionFromReview(submission.id);
      withdrawn += 1;
    } catch {
      failures.push(submission.id);
    }
  }

  await auditLog({
    entityType: "Project",
    entityId: project.id,
    action: "PROJECT_FLAGGED",
    actor: actor.auditActor,
    actorType: actor.actorType,
    afterValue: withAuditExtra(actor, {
      flaggedReason: input.reason ?? null,
      withdrawn,
      withdrawFailures: failures,
    }),
    description: `Flagged project "${project.title}"${input.reason ? `: ${input.reason}` : ""}`,
  });
  return { projectId: project.id, title: project.title, withdrawn, failures };
}

export async function unflagProject(input: {
  actor: ServiceActor;
  projectId: string;
}) {
  const { actor } = input;
  const project = await loadProject(input.projectId);
  if (!project.flaggedAt) {
    throw new ProjectAdminError("That project is not flagged.");
  }
  await prisma.project.update({
    where: { id: project.id },
    data: { flaggedAt: null, flaggedReason: null, flaggedById: null },
  });
  expireExplore();

  await auditLog({
    entityType: "Project",
    entityId: project.id,
    action: "PROJECT_UNFLAGGED",
    actor: actor.auditActor,
    actorType: actor.actorType,
    beforeValue: { flagged: true },
    afterValue: withAuditExtra(actor, { flagged: false }),
    description: `Cleared the flag on project "${project.title}"`,
  });

  const pending = await prisma.submission.findFirst({
    where: {
      projectId: project.id,
      status: "SUBMITTED",
      ariSubmissionId: null,
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  const sent = pending ? await sendSubmissionToReview(pending.id) : null;
  return { projectId: project.id, title: project.title, sent };
}

export async function permanentlyRejectProject(input: {
  actor: ServiceActor;
  projectId: string;
  reason: string;
}) {
  const { actor, reason } = input;
  const project = await loadProject(input.projectId);
  if (project.permanentlyRejectedAt) {
    throw new ProjectAdminError(
      "That project is already permanently rejected.",
    );
  }

  // paid ships keep their credits; only ships still waiting are closed
  const waiting = await prisma.submission.findMany({
    where: {
      projectId: project.id,
      status: { in: [...awaitingReviewStatuses] },
      creditsAwarded: null,
    },
    select: { id: true, status: true, ariSubmissionId: true },
  });
  const rejectedAt = new Date();
  await prisma.$transaction([
    markProjectPermanentlyRejected(prisma, project.id, reason, rejectedAt),
    ...waiting.map((submission) =>
      prisma.submission.update({
        where: { id: submission.id },
        data: {
          status: "REJECTED",
          reviewedAt: rejectedAt,
          reviewedById: actor.userId,
          reviewReason: reason,
          ariDecision: null,
          ariSendError: null,
        },
      }),
    ),
  ]);

  const withdrawFailures: string[] = [];
  for (const submission of waiting) {
    if (!submission.ariSubmissionId) continue;
    try {
      await withdrawSubmissionFromReview(submission.id);
    } catch {
      withdrawFailures.push(submission.id);
    }
  }

  await auditLog({
    entityType: "Project",
    entityId: project.id,
    action: "PROJECT_PERMANENTLY_REJECTED",
    actor: actor.auditActor,
    actorType: actor.actorType,
    afterValue: withAuditExtra(actor, {
      reason,
      rejectedSubmissions: waiting.map((submission) => submission.id),
      withdrawFailures,
    }),
    description: `Permanently rejected project "${project.title}": ${reason}`,
  });
  for (const submission of waiting) await notifyMakerOfReview(submission.id);
  return {
    projectId: project.id,
    title: project.title,
    closed: waiting.length,
    withdrawFailures,
  };
}

export async function liftPermanentRejection(input: {
  actor: ServiceActor;
  projectId: string;
}) {
  const { actor } = input;
  const project = await loadProject(input.projectId);
  if (!project.permanentlyRejectedAt) {
    throw new ProjectAdminError("That project is not permanently rejected.");
  }
  await prisma.project.update({
    where: { id: project.id },
    data: { permanentlyRejectedAt: null, permanentlyRejectedReason: null },
  });

  await auditLog({
    entityType: "Project",
    entityId: project.id,
    action: "PROJECT_PERMANENT_REJECTION_LIFTED",
    actor: actor.auditActor,
    actorType: actor.actorType,
    beforeValue: { reason: project.permanentlyRejectedReason },
    afterValue: withAuditExtra(actor, { permanentlyRejected: false }),
    description: `Lifted the permanent rejection on project "${project.title}"`,
  });
  return { projectId: project.id, title: project.title };
}
