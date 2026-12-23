import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { countHoursChecks } from "@/lib/unclearJournals";
import type {
  AttentionPanelInput,
  AttentionSubmission,
} from "./admin-attention-panel";

export const ATTENTION_STALE_DAYS = 14;
const DAY_MS = 86_400_000;
const SUBMISSION_WINDOW = 500;
const AUDIT_WINDOW = 200;
const attentionCacheSeconds = 90;
export const adminAttentionTag = "admin-attention";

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

async function countLedgerMismatchedUsers(): Promise<number> {
  const rows = await prisma.$queryRaw<{ total: number }[]>`
    SELECT COUNT(*)::int AS "total"
    FROM "User" u
    JOIN (
      SELECT "userId", SUM("amount") AS "movementSum"
      FROM "CreditTransaction"
      GROUP BY "userId"
    ) m ON m."userId" = u."id"
    WHERE u."creditsBalance" <> m."movementSum"
  `;
  return rows[0]?.total ?? 0;
}

async function buildAttentionInput(options: {
  superadmin: boolean;
}): Promise<AttentionPanelInput> {
  const checkedAt = new Date();
  const staleCutoff = new Date(checkedAt.getTime() - ATTENTION_STALE_DAYS * DAY_MS);

  const approvalsWithoutHoursIds = options.superadmin
    ? await approvalsWithoutHoursAuditIds()
    : [];

  const [submissions, unauthorized, ledgerMismatchedUsers, stranded, hoursChecks] = await Promise.all([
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
    countLedgerMismatchedUsers(),
    prisma.user.count({
      where: { creditsBalance: { not: 0 }, creditTransactions: { none: {} } },
    }),
    countHoursChecks(),
  ]);

  const ids = submissions.map((s) => s.id);

  const accepted = await prisma.auditLog.findMany({
    where: {
      entityType: "Submission",
      action: "SUBMISSION_ACCEPTED",
      entityId: { in: ids },
    },
    select: { entityId: true, afterValue: true },
  });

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
    hoursChecks,
  };
}

const cachedAttentionInput = unstable_cache(buildAttentionInput, ["admin-attention"], {
  tags: [adminAttentionTag],
  revalidate: attentionCacheSeconds,
});

export function loadAttentionInput(options: {
  superadmin: boolean;
}): Promise<AttentionPanelInput> {
  return cachedAttentionInput({ superadmin: options.superadmin });
}
