import { prisma } from "@/lib/prisma";
import type {
  AttentionPanelInput,
  AttentionSubmission,
} from "./admin-attention-panel";

export const ATTENTION_STALE_DAYS = 14;
const DAY_MS = 86_400_000;
const SUBMISSION_WINDOW = 500;
const AUDIT_WINDOW = 200;

const SUBMISSION_SELECT = {
  id: true,
  projectId: true,
  status: true,
  createdAt: true,
  creditsAwarded: true,
  hackatimeHours: true,
  ariApprovedHours: true,
  ariDecision: true,
  ariSendError: true,
  ariFraudVerdict: true,
  ariFraudTrustScore: true,
  ariFraudCheckedAt: true,
  unifiedAirtableRecordId: true,
  unifiedError: true,
  unifiedSentAt: true,
  unifiedClaimedAt: true,
} as const;

async function approvalsWithoutHoursAuditIds(): Promise<string[]> {
  const rows = await prisma.auditLog.findMany({
    where: {
      entityType: "Submission",
      action: "SUBMISSION_APPROVAL_WITHOUT_HOURS",
    },
    orderBy: { createdAt: "desc" },
    take: AUDIT_WINDOW,
    select: { entityId: true },
  });
  return rows.map((row) => row.entityId);
}

export async function loadAttentionInput(options: {
  superadmin: boolean;
  checkedAt?: Date;
}): Promise<AttentionPanelInput> {
  const checkedAt = options.checkedAt ?? new Date();
  const staleCutoff = new Date(checkedAt.getTime() - ATTENTION_STALE_DAYS * DAY_MS);

  const approvalsWithoutHoursIds = options.superadmin
    ? await approvalsWithoutHoursAuditIds()
    : [];

  const [submissions, unauthorized, movementSums, stranded] = await Promise.all([
    prisma.submission.findMany({
      where: {
        OR: [
          { status: "ACCEPTED" },
          { ariSendError: { not: null } },
          { ariFraudVerdict: "failed" },
          { status: "SUBMITTED", createdAt: { lt: staleCutoff } },
          ...(approvalsWithoutHoursIds.length > 0
            ? [{ id: { in: approvalsWithoutHoursIds } }]
            : []),
        ],
      },
      orderBy: { updatedAt: "desc" },
      take: SUBMISSION_WINDOW,
      select: SUBMISSION_SELECT,
    }),
    options.superadmin
      ? prisma.auditLog.count({
          where: {
            action: "UNAUTHORIZED_ACCESS_ATTEMPT",
            createdAt: { gte: new Date(checkedAt.getTime() - DAY_MS) },
          },
        })
      : Promise.resolve(0),
    prisma.creditTransaction.groupBy({
      by: ["userId"],
      _sum: { amount: true },
    }),
    prisma.user.count({
      where: { creditsBalance: { not: 0 }, creditTransactions: { none: {} } },
    }),
  ]);

  const ids = submissions.map((s) => s.id);

  const [accepted, balanceRows] = await Promise.all([
    prisma.auditLog.findMany({
      where: {
        entityType: "Submission",
        action: "SUBMISSION_ACCEPTED",
        entityId: { in: ids },
      },
      select: { entityId: true, afterValue: true },
    }),
    prisma.user.findMany({
      where: { id: { in: movementSums.map((m) => m.userId) } },
      select: { id: true, creditsBalance: true },
    }),
  ]);

  const rows: AttentionSubmission[] = submissions.map((s) => ({
    id: s.id,
    projectId: s.projectId,
    status: s.status,
    createdAt: s.createdAt.toISOString(),
    creditsAwarded: s.creditsAwarded,
    hackatimeHours: s.hackatimeHours,
    ariApprovedHours: s.ariApprovedHours,
    ariDecision: s.ariDecision,
    ariSendError: s.ariSendError,
    ariFraudVerdict: s.ariFraudVerdict,
    ariFraudTrustScore: s.ariFraudTrustScore,
    ariFraudCheckedAt: s.ariFraudCheckedAt?.toISOString() ?? null,
    unifiedAirtableRecordId: s.unifiedAirtableRecordId,
    unifiedError: s.unifiedError,
    unifiedSentAt: s.unifiedSentAt?.toISOString() ?? null,
    unifiedClaimedAt: s.unifiedClaimedAt?.toISOString() ?? null,
  }));

  const balanceById = new Map(balanceRows.map((b) => [b.id, b.creditsBalance]));
  const ledgerMismatchedUsers = movementSums.filter(
    (m) => balanceById.get(m.userId) !== (m._sum.amount ?? 0),
  ).length;

  return {
    checkedAt: checkedAt.toISOString(),
    superadmin: options.superadmin,
    staleAfterDays: ATTENTION_STALE_DAYS,
    submissions: rows,
    unexplainedDeflationIds: accepted
      .filter((row) => {
        const value = row.afterValue as { unexplainedDeflation?: unknown } | null;
        return value?.unexplainedDeflation === true;
      })
      .map((row) => row.entityId),
    approvalsWithoutHoursIds,
    unauthorizedAttemptsLast24h: unauthorized,
    ledgerMismatchedUsers,
    balancesWithNoMovements: stranded,
  };
}