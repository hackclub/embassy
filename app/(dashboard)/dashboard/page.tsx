import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { generateApiKeyWithHash, hasPIIAccess, ROLE_LABEL } from "@/lib/org";
import { getYSWSContext } from "@/lib/ysws-context";
import ListCard from "@/components/console/list-card";
import StageChartCard, {
  type StageRowTone,
} from "@/components/console/stage-chart-card";
import OrdersViewClient from "./OrdersViewClient";
import ApiIntegrationPanel from "./ApiIntegrationPanel";
import { ArrowUpRightIcon } from "lucide-react";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import PageHeader from "@/components/console/page-header";

const STAGE_ORDER = [
  "AWAITING_RECIPIENT_DETAILS",
  "RECIPIENT_DETAILS_RECEIVED",
  "DRAFTING",
  "DRAFT_READY",
  "SENT_TO_HQ",
  "RECEIVED_FROM_HQ",
  "SHIPPING",
  "DELIVERED",
  "CANCELLED",
  "ERROR",
] as const;

const STAGE_LABELS: Record<string, string> = {
  AWAITING_RECIPIENT_DETAILS: "Awaiting details",
  RECIPIENT_DETAILS_RECEIVED: "Details received",
  DRAFTING: "Drafting",
  DRAFT_READY: "Draft ready",
  SENT_TO_HQ: "Sent to HQ",
  RECEIVED_FROM_HQ: "Received from HQ",
  SHIPPING: "Shipping",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
  ERROR: "Error",
};

const NEEDS_ATTENTION_STATES = [
  "AWAITING_RECIPIENT_DETAILS",
  "RECIPIENT_DETAILS_RECEIVED",
  "DRAFTING",
  "ERROR",
];

function stageTone(state: string): StageRowTone {
  if (NEEDS_ATTENTION_STATES.includes(state)) return "warning";
  if (state === "DELIVERED") return "active";
  if (state === "ERROR" || state === "CANCELLED") return "error";
  if (state === "DRAFTING" || state === "DRAFT_READY") return "default";
  return "muted";
}

function dateLabel(iso: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
  }).format(new Date(iso));
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ ysws?: string; view?: string }>;
}) {
  const params = await searchParams;
  const context = await getYSWSContext();

  // The layout guarantees a usable context before rendering this page.
  if (!context || context.accessibleYSWSes.length === 0) {
    return null;
  }

  const requested = params.ysws ?? null;
  const activeYSWS =
    context.accessibleYSWSes.find((y) => y.yswsId === requested) ??
    context.activeYSWS ??
    context.accessibleYSWSes[0];

  if (!activeYSWS) {
    return null;
  }

  const q = (next: "overview" | "orders" | "api") =>
    `/dashboard?ysws=${activeYSWS.yswsId}${
      next === "overview" ? "" : `&view=${next}`
    }`;

  const view =
    params.view === "orders" || params.view === "api" ? params.view : "overview";

  // `context.role` is the caller's role: the page is reachable at ORGANIZER (the
  // layout gates it) and PII is deliberately narrower than that.
  const canViewPII = hasPIIAccess(context.role);

  // `user.name` is the account holder's legal name, so it is selected only for
  // a superadmin: the rows below go to a client component, which means a name
  // fetched-then-masked would still be shipped in the RSC payload. An organizer
  // or admin still gets the email fallback on the "created by" column.
  const record = await prisma.ySWS.findUnique({
    where: { id: activeYSWS.yswsId },
    include: {
      orders: {
        orderBy: { createdAt: "desc" },
        // `select`, not `include`: `recipientName` is the legal name printed on
        // the passport, so it is fetched only for a superadmin. The rows below
        // go to a client component, which means a name fetched-then-masked
        // would still ship in the RSC payload. An organizer gets the email
        // instead, which is the identifier they match on anyway.
        select: {
          id: true,
          totalQuantity: true,
          currentState: true,
          note: true,
          createdAt: true,
          recipientEmail: true,
          ...(canViewPII ? { recipientName: true } : { recipientName: false }),
          user: {
            select: {
              ...(canViewPII ? { name: true } : { name: false }),
              email: true,
            },
          },
        },
      },
    },
  });

  // generate the first API key on view so organizers never see an empty panel
  let apiKeyDisplay = activeYSWS.yswsApiKeyDisplay;
  if (record && !record.apiKeyHash) {
    const gen = await generateApiKeyWithHash();
    await prisma.ySWS.update({
      where: { id: activeYSWS.yswsId },
      data: {
        apiKeyHash: gen.hash,
        apiKeyPrefix: gen.prefix,
        apiKeyDisplay: gen.display,
        apiKeyExpiresAt: gen.expiresAt,
        apiKeyScopes: gen.scopes,
      },
    });
    apiKeyDisplay = gen.display;
  }

  const orderList = record?.orders ?? [];
  const totalOrdered = orderList.reduce((sum, o) => sum + o.totalQuantity, 0);
  const delivered = orderList.filter((o) => o.currentState === "DELIVERED").length;
  const needsAttention = orderList.filter((o) =>
    NEEDS_ATTENTION_STATES.includes(o.currentState),
  );

  // Prisma omits columns selected as `false`, so on the non-PII branch `name`
  // is absent from the result type. Read it as nullable data instead, which
  // collapses "withheld" into the same email fallback the render already had.
  const createdByName = (u: (typeof orderList)[number]["user"]) =>
    (u as { name?: string | null } | null)?.name ?? null;

  // Same story for `recipientName`: absent from the result type on the
  // non-superadmin branch, so read it as nullable data. A null here collapses
  // into the email fallback the render already had, which is what an
  // organiser wants to see anyway.
  const recipientNameOf = (o: (typeof orderList)[number]) =>
    (o as { recipientName?: string | null }).recipientName ?? null;

  const orderRows = orderList.map((o) => ({
    id: o.id,
    recipientName: recipientNameOf(o),
    recipientEmail: o.recipientEmail,
    currentState: o.currentState,
    totalQuantity: o.totalQuantity,
    createdAt: o.createdAt.toISOString(),
    note: o.note,
    createdBy: createdByName(o.user) ?? o.user?.email ?? null,
  }));

  const stageCounts = new Map<string, number>();
  for (const o of orderList) {
    stageCounts.set(o.currentState, (stageCounts.get(o.currentState) ?? 0) + 1);
  }
  const stageRows = STAGE_ORDER.map((state) => ({
    state,
    label: STAGE_LABELS[state] ?? state,
    count: stageCounts.get(state) ?? 0,
  })).filter((r) => r.count > 0);

  if (view === "orders") {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Orders"
          description={`${activeYSWS.yswsName} (${activeYSWS.orgName}) · ${orderList.length} order${
            orderList.length === 1 ? "" : "s"
          }`}
          backHref={q("overview")}
          backLabel="Back to overview"
        />
        <OrdersViewClient
          rows={orderRows}
          searchPlaceholder="Recipient name or email"
        />
      </div>
    );
  }

  if (view === "api") {
    return (
      <div className="space-y-6">
        <PageHeader
          title="API integration"
          description="Create passport orders straight from your YSWS shop."
          backHref={q("overview")}
          backLabel="Back to overview"
        />
        <ApiIntegrationPanel
          orgId={activeYSWS.orgId}
          yswsId={activeYSWS.yswsId}
          apiKeyDisplay={apiKeyDisplay}
          yswsName={activeYSWS.yswsName}
        />
      </div>
    );
  }

  const stats = [
    { label: "Orders placed", value: orderList.length, href: q("orders") },
    { label: "Passports ordered", value: totalOrdered, href: q("orders") },
    { label: "Needs attention", value: needsAttention.length, href: q("orders") },
    { label: "Delivered", value: delivered, href: q("orders") },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">
            {activeYSWS.orgName}
          </h1>
          <p className="text-sm text-muted-foreground">
            {activeYSWS.yswsName} · you are a{" "}
            {ROLE_LABEL[context.role].toLowerCase()}
          </p>
        </div>
        <Link
          href={q("api")}
          className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          API integration →
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((card) => (
          <Card key={card.label} className="gap-0 py-4">
            <CardHeader className="p-0">
              <CardDescription>{card.label}</CardDescription>
              <CardTitle className="text-3xl font-semibold tabular-nums">
                <Link
                  href={card.href}
                  className="flex items-center justify-between gap-2 underline-offset-4 hover:underline"
                >
                  {card.value}
                  <ArrowUpRightIcon className="size-4 text-muted-foreground" />
                </Link>
              </CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <StageChartCard
            title="Orders by stage"
            description={`${orderList.length} order${
              orderList.length === 1 ? "" : "s"
            } for this YSWS`}
            rows={stageRows.map((r) => ({
              label: r.label,
              count: r.count,
              tone: stageTone(r.state),
            }))}
          />
        </div>
        <ListCard
          title="Needs attention"
          description="Waiting on details or stuck"
          viewAllHref={q("orders")}
          rows={needsAttention.slice(0, 6).map((o) => ({
            id: o.id,
            title: recipientNameOf(o) ?? o.recipientEmail ?? "Unnamed",
            subtitle: o.recipientEmail ?? undefined,
            meta: dateLabel(o.createdAt.toISOString()),
          }))}
          emptyText="All clear — nothing waiting on you."
        />
      </div>

      <div>
        <h2 className="mb-3 text-lg font-semibold tracking-tight">
          Recent orders
        </h2>
        <OrdersViewClient
          rows={orderRows.slice(0, 25)}
          searchPlaceholder="Recipient name or email"
          pageSize={10}
          viewAllHref={q("orders")}
        />
      </div>
    </div>
  );
}
