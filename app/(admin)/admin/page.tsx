import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireAdminPage } from "@/lib/guards";
import { hasPIIAccess, orgScopeForActor, orgScopeWhere } from "@/lib/org";
import { isAirtableConfigured } from "@/lib/airtable";
import { isUnifiedEnabled, PENDING_UNIFIED_WHERE } from "@/lib/unified";
import { summariseOrderPipeline } from "@/lib/orderPipeline";
import { loadAttentionInput } from "@/lib/services/admin-attention-panel.query";
import { detectAttention } from "@/lib/services/admin-attention-panel";
import PageHeader from "@/components/console/page-header";
import StageChartCard, { type StageRowTone } from "@/components/console/stage-chart-card";
import { CardAction } from "@/components/ui/card";
import AdminOverviewClient from "./AdminOverviewClient";
import AirtableMirrorPanel from "./AirtableMirrorPanel";
import AttentionPanel from "./AttentionPanel";
import EmailQueuePanel from "./EmailQueuePanel";
import UnifiedRetryPanel from "./UnifiedRetryPanel";
import OverviewTiles from "./overviewTiles";

function stageTone(state: string): StageRowTone {
  if (state === "ERROR") return "error";
  if (state === "AWAITING_RECIPIENT_DETAILS") return "warning";
  if (state === "DELIVERED") return "active";
  if (state === "CANCELLED") return "muted";
  return "default";
}

function plural(count: number, one: string, many: string) {
  return `${count.toLocaleString("en-GB")} ${count === 1 ? one : many}`;
}

export default async function AdminPage() {
  const user = await requireAdminPage();

  const canViewPII = hasPIIAccess(user.role);
  const scope = await orgScopeForActor(user);

  const [
    orgCount,
    orderStates,
    organizerCount,
    userCount,
    pendingFulfillments,
    recentOrders,
    attentionInput,
    pendingUnifiedCount,
  ] = await Promise.all([
    prisma.org.count(),
    prisma.passportOrder.groupBy({
      by: ["currentState"],
      where: orgScopeWhere(scope),
      _count: { _all: true },
    }),
    prisma.user.count({ where: { role: { in: ["ORGANIZER", "ADMIN"] } } }),
    prisma.user.count(),
    prisma.shopOrder.count({ where: { status: "PENDING" } }),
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
    prisma.submission.count({ where: PENDING_UNIFIED_WHERE }),
  ]);

  const pipeline = summariseOrderPipeline(
    orderStates.map((row) => ({ state: row.currentState, count: row._count._all })),
  );

  const recentOrdersRows = recentOrders.map((o) => ({
    id: o.id,
    recipientName: o.recipientName ?? null,
    org: { name: o.org.name },
    ysws: o.ysws ? { name: o.ysws.name } : null,
    currentState: o.currentState,
    createdAt: o.createdAt.toISOString(),
  }));

  const attention = detectAttention(attentionInput);

  const tiles = [
    {
      label: "Open passport orders",
      value: pipeline.open,
      hint: `${pipeline.awaitingRecipient.toLocaleString("en-GB")} awaiting details, ${pipeline.errored.toLocaleString("en-GB")} in error`,
      href: "/admin/orders",
      warn: pipeline.errored > 0,
    },
    {
      label: "Passports delivered",
      value: pipeline.delivered,
      hint: `Of ${plural(pipeline.total, "order", "orders")} placed`,
      href: "/admin/orders",
    },
    {
      label: "Shop orders to fulfil",
      value: pendingFulfillments,
      hint: pendingFulfillments === 0 ? "Nothing waiting to ship" : "Waiting on confirmation",
      href: "/admin/shop/fulfillment",
      warn: pendingFulfillments > 0,
    },
    {
      label: "Registered users",
      value: userCount,
      hint: `${plural(organizerCount, "organizer", "organizers")} across ${plural(orgCount, "organisation", "organisations")}`,
      href: "/admin/users",
    },
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        className="mb-0"
        title="Overview"
        description="What needs a person today, and where passport orders stand across every organisation you can see."
      />

      <OverviewTiles tiles={tiles} />

      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <AttentionPanel result={attention} />
        </div>
        <StageChartCard
          title="Passport orders by stage"
          description={`${plural(pipeline.total, "order", "orders")}, ${pipeline.open.toLocaleString("en-GB")} still open`}
          rows={pipeline.stages.map((stage) => ({
            label: stage.label,
            count: stage.count,
            tone: stageTone(stage.state),
          }))}
          action={
            <CardAction>
              <Link
                href="/admin/orders"
                className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                All orders
              </Link>
            </CardAction>
          }
        />
      </div>

      <section className="space-y-3">
        <h2 className="text-base font-semibold tracking-tight">Recent passport orders</h2>
        <AdminOverviewClient recentOrders={recentOrdersRows} />
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight">Sync and queues</h2>
          <p className="text-sm text-muted-foreground">
            Run these by hand when a scheduled job has fallen behind.
          </p>
        </div>
        <div className="grid items-start gap-4 lg:grid-cols-3">
          <UnifiedRetryPanel pending={pendingUnifiedCount} configured={isUnifiedEnabled()} />
          <AirtableMirrorPanel configured={isAirtableConfigured()} />
          <EmailQueuePanel />
        </div>
      </section>
    </div>
  );
}
