import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { stampAmount } from "../../currency";
import { notFound } from "../../errors";
import { scrubText } from "../activity/scrub";
import { peopleById } from "../shared/people";
import { revertShortfall } from "../users/balance";

export const submissionSelect = {
  id: true,
  status: true,
  ariPhase: true,
  ariDecision: true,
  ariSubmissionId: true,
  ariApprovedHours: true,
  hackatimeHours: true,
  creditsAwarded: true,
  unifiedAirtableRecordId: true,
  unifiedSentAt: true,
  unifiedError: true,
  reviewedAt: true,
  createdAt: true,
} as const;

export const projectSelect = {
  id: true,
  title: true,
  description: true,
  githubUrl: true,
  demoUrl: true,
  thumbnailUrl: true,
  userId: true,
  hackatimeProjects: true,
  aiDeclaration: true,
  flaggedAt: true,
  permanentlyRejectedAt: true,
  updatedAt: true,
  user: { select: { creditsBalance: true } },
  submissions: {
    orderBy: [{ createdAt: "desc" as const }, { id: "asc" as const }],
    select: submissionSelect,
  },
} satisfies Prisma.ProjectSelect;

type SubmissionRow = Awaited<
  ReturnType<
    typeof prisma.submission.findMany<{ select: typeof submissionSelect }>
  >
>[number];
export type ProjectRow = Awaited<
  ReturnType<typeof prisma.project.findMany<{ select: typeof projectSelect }>>
>[number];

export function serializeSubmission(row: SubmissionRow) {
  return {
    id: row.id,
    status: row.status.toLowerCase(),
    ship_id: row.ariSubmissionId,
    phase: row.ariPhase,
    decision: row.ariDecision,
    approved_hours: row.ariApprovedHours,
    credits_awarded:
      row.creditsAwarded === null ? null : stampAmount(row.creditsAwarded),
    unified:
      row.unifiedAirtableRecordId || row.unifiedSentAt || row.unifiedError
        ? {
            record_id: row.unifiedAirtableRecordId,
            sent_at: row.unifiedSentAt?.toISOString() ?? null,
            error: row.unifiedError ? scrubText(row.unifiedError) : null,
          }
        : null,
    created_at: row.createdAt.toISOString(),
  };
}

function projectSummary(row: ProjectRow, owner: unknown) {
  const latest = row.submissions[0];
  const approved = row.submissions
    .filter((submission) => submission.status === "ACCEPTED")
    .reduce((sum, submission) => sum + (submission.ariApprovedHours ?? 0), 0);
  return {
    id: row.id,
    title: row.title,
    owner,
    status: latest ? latest.status.toLowerCase() : "draft",
    stage: latest?.ariPhase ?? null,
    approved_hours: approved,
    tracked_hours: latest?.hackatimeHours ?? null,
    code_url: row.githubUrl,
    demo_url: row.demoUrl,
    screenshot_url: row.thumbnailUrl,
    submitted_at: latest?.createdAt.toISOString() ?? null,
    reviewed_at: latest?.reviewedAt?.toISOString() ?? null,
    updated_at: row.updatedAt.toISOString(),
    ship_id: latest?.ariSubmissionId ?? null,
    permanently_rejected: row.permanentlyRejectedAt !== null,
  };
}

export async function serializeProjects(rows: ProjectRow[], pii: boolean) {
  const owners = await peopleById(
    rows.map((row) => row.userId),
    pii,
  );
  return rows.map((row) => projectSummary(row, owners.get(row.userId) ?? null));
}

export async function projectDetail(projectId: string, pii: boolean) {
  const row = await prisma.project.findUnique({
    where: { id: projectId },
    select: projectSelect,
  });
  if (!row) throw notFound("No such project.");
  const [summary] = await serializeProjects([row], pii);
  const history = await prisma.auditLog.findMany({
    where: { entityType: "Project", entityId: row.id },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: 50,
    select: { action: true, description: true, createdAt: true },
  });
  return {
    project: {
      ...summary,
      description: row.description,
      hackatime_projects: row.hackatimeProjects,
      ai_usage: row.aiDeclaration,
      history: history.map((entry) => ({
        at: entry.createdAt.toISOString(),
        kind: entry.action.toLowerCase(),
        detail: pii && entry.description ? scrubText(entry.description) : "",
      })),
      revert_shortfall: await revertShortfall(
        row.userId,
        row.user.creditsBalance,
        row.id,
      ),
    },
  };
}
