import { prisma } from "@/lib/prisma";
import { requireAdminPage } from "@/lib/guards";
import { isJournalReviewEnabled, journalReviewTabWhere } from "@/lib/journalReview";
import { hasPIIAccess, orgScopeForActor, orgScopeWhere } from "@/lib/org";
import { PENDING_UNIFIED_WHERE } from "@/lib/unified";
import { loadAnalytics } from "@/lib/services/analytics.service";
import { loadAttentionInput } from "@/lib/services/admin-attention-panel.query";
import { detectAttention } from "@/lib/services/admin-attention-panel";
import TrendCard from "./analytics/trendCard";
import AdminOverviewClient from "./AdminOverviewClient";
import AttentionPanel from "./AttentionPanel";
import WorkQueuesCard, { type WorkQueue } from "./WorkQueuesCard";

export default async function AdminPage() {
  const user = await requireAdminPage();

  const canViewPII = hasPIIAccess(user.role);
  const scope = await orgScopeForActor(user);
  const journalReviewEnabled = isJournalReviewEnabled();

  const [
    orgCount,
    orderCount,
    organizerCount,
    userCount,
    recentOrders,
    attentionInput,
    pendingFulfillmentCount,
    awaitingDetailsCount,
    flaggedProjectCount,
    pendingUnifiedCount,
    journalsToReviewCount,
    analytics,
  ] = await Promise.all([
    prisma.org.count(),
    prisma.passportOrder.count({ where: orgScopeWhere(scope) }),
    prisma.user.count({ where: { role: { in: ["ORGANIZER", "ADMIN"] } } }),
    prisma.user.count(),
    prisma.passportOrder.findMany({
      where: orgScopeWhere(scope),
      orderBy: { createdAt: "desc" },
      take: 25,
      select: {
        id: true,
        ...(canViewPII ? { recipientName: true } : { recipientName: false }),
        currentState: true,
        createdAt: true,
        org: { select: { name: true } },
        ysws: { select: { name: true } },
      },
    }),
    loadAttentionInput({ superadmin: canViewPII }),
    prisma.shopOrder.count({ where: { status: "PENDING" } }),
    prisma.passportOrder.count({
      where: { ...orgScopeWhere(scope), currentState: "AWAITING_RECIPIENT_DETAILS" },
    }),
    prisma.project.count({ where: { flaggedAt: { not: null } } }),
    prisma.submission.count({ where: PENDING_UNIFIED_WHERE }),
    journalReviewEnabled
      ? prisma.submission.count({ where: journalReviewTabWhere("toReview") })
      : Promise.resolve(0),
    loadAnalytics(scope),
  ]);

  const recentOrdersRows = recentOrders.map((o) => ({
    id: o.id,
    recipientName: o.recipientName ?? null,
    org: { name: o.org.name },
    ysws: o.ysws ? { name: o.ysws.name } : null,
    currentState: o.currentState,
    createdAt: o.createdAt.toISOString(),
  }));

  const queues: WorkQueue[] = [
    ...(journalReviewEnabled
      ? [
          {
            label: "Journals to review",
            hint: "submitted and waiting for a decision",
            count: journalsToReviewCount,
            href: "/admin/journals",
          },
        ]
      : []),
    {
      label: "Prizes to ship",
      hint: "shop orders not yet delivered",
      count: pendingFulfillmentCount,
      href: "/admin/shop/fulfillment",
    },
    {
      label: "Passports awaiting details",
      hint: "recipient has not filled in the form",
      count: awaitingDetailsCount,
      href: "/admin/orders",
    },
    {
      label: "Flagged projects",
      hint: "marked for a second look",
      count: flaggedProjectCount,
      href: "/admin/projects?flagged=1",
    },
    {
      label: "Waiting for Unified",
      hint: "approved but not handed off yet",
      count: pendingUnifiedCount,
      href: "/admin/operations",
    },
  ];

  return (
    <AdminOverviewClient
      stats={{ orgCount, orderCount, organizerCount, userCount, pendingFulfillmentCount }}
      recentOrders={recentOrdersRows}
      trend={<TrendCard series={analytics.series} windowDays={analytics.windowDays} />}
      queues={<WorkQueuesCard queues={queues} />}
      attention={<AttentionPanel result={detectAttention(attentionInput)} />}
    />
  );
}
