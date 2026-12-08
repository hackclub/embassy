import { prisma } from "@/lib/prisma";
import { getZineBonusEnabled } from "@/lib/appSettings";
import { PENDING_UNIFIED_WHERE } from "@/lib/unified";
import { loadAriHitRate } from "./ariHitRate";

const recentProblemLimit = 6;

export type OperationsStatus = Awaited<ReturnType<typeof loadOperationsStatus>>;

export async function loadOperationsStatus() {
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [
    pendingUnified,
    unifiedErrorCount,
    lastUnifiedPush,
    emailPending,
    emailFailed,
    emailSentToday,
    unifiedErrors,
    emailFailures,
    zineBonusEnabled,
    ariHitRate,
  ] = await Promise.all([
    prisma.submission.count({ where: PENDING_UNIFIED_WHERE }),
    prisma.submission.count({ where: { unifiedError: { not: null } } }),
    prisma.submission.findFirst({
      where: { unifiedSentAt: { not: null } },
      orderBy: { unifiedSentAt: "desc" },
      select: { unifiedSentAt: true },
    }),
    prisma.emailDelivery.count({ where: { status: "pending" } }),
    prisma.emailDelivery.count({ where: { status: "failed" } }),
    prisma.emailDelivery.count({ where: { status: "sent", sentAt: { gte: dayAgo } } }),
    prisma.submission.findMany({
      where: { unifiedError: { not: null } },
      orderBy: { updatedAt: "desc" },
      take: recentProblemLimit,
      select: { id: true, title: true, projectId: true, unifiedError: true, updatedAt: true },
    }),
    prisma.emailDelivery.findMany({
      where: { status: "failed" },
      orderBy: { createdAt: "desc" },
      take: recentProblemLimit,
      select: { id: true, eventType: true, attempts: true, lastAttemptAt: true, createdAt: true },
    }),
    getZineBonusEnabled(),
    loadAriHitRate(),
  ]);

  return {
    unified: {
      pending: pendingUnified,
      errors: unifiedErrorCount,
      lastPushAt: lastUnifiedPush?.unifiedSentAt?.toISOString() ?? null,
    },
    email: { pending: emailPending, failed: emailFailed, sentToday: emailSentToday },
    zineBonusEnabled,
    ariHitRate,
    problems: [
      ...unifiedErrors.map((submission) => ({
        id: `unified-${submission.id}`,
        kind: "Unified" as const,
        title: submission.title,
        detail: submission.unifiedError ?? "",
        href: submission.projectId ? `/admin/projects/${submission.projectId}` : null,
        at: submission.updatedAt.toISOString(),
      })),
      ...emailFailures.map((delivery) => ({
        id: `email-${delivery.id}`,
        kind: "Email" as const,
        title: delivery.eventType.toLowerCase().replaceAll("_", " "),
        detail: `gave up after ${delivery.attempts} ${delivery.attempts === 1 ? "attempt" : "attempts"}`,
        href: null,
        at: (delivery.lastAttemptAt ?? delivery.createdAt).toISOString(),
      })),
    ].sort((left, right) => right.at.localeCompare(left.at)),
  };
}
