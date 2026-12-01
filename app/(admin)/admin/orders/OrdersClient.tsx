"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangleIcon, CheckCircle2Icon, ClockIcon, PackageIcon, PlusIcon } from "lucide-react";
import PageHeader from "@/components/console/page-header";
import DataTable from "@/components/console/data-table";
import FilterBar from "@/components/console/filter-bar";
import StatusBadge from "@/components/console/status-badge";
import {
  mapOrderStateToVariant,
  mapFulfillmentStatusToVariant,
} from "@/components/console/status-variant";
import MetricTile from "@/components/console/MetricTile";
import { Button } from "@/components/ui/button";
import BreakdownCard from "@/components/console/BreakdownCard";

type OrderRow = {
  id: string;
  recipientName: string | null;
  recipientEmail: string | null;
  org: { name: string };
  ysws: { id: string; name: string } | null;
  currentState: string;
  status: string;
  createdAt: string;
};

const STATE_OPTIONS = [
  { value: "AWAITING_RECIPIENT_DETAILS", label: "Awaiting details" },
  { value: "RECIPIENT_DETAILS_RECEIVED", label: "Details received" },
  { value: "DRAFTING", label: "Drafting" },
  { value: "DRAFT_READY", label: "Draft ready" },
  { value: "SENT_TO_HQ", label: "Sent to HQ" },
  { value: "RECEIVED_FROM_HQ", label: "Received from HQ" },
  { value: "SHIPPING", label: "Shipping" },
  { value: "DELIVERED", label: "Delivered" },
  { value: "CANCELLED", label: "Cancelled" },
  { value: "ERROR", label: "Error" },
];

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

function dateLabel(d: string) {
  return dateFormatter.format(new Date(d));
}

const COLUMNS = [
  {
    key: "createdAt",
    header: "When",
    sortable: true,
    className: "whitespace-nowrap",
    render: (o: OrderRow) => dateLabel(o.createdAt),
  },
  {
    key: "recipientName",
    header: "Recipient",
    sortable: true,
    render: (o: OrderRow) => (
      <Link
        href={`/admin/orders/${o.id}`}
        className="font-medium underline-offset-4 hover:underline"
      >
        {o.recipientName ?? "Unnamed"}
      </Link>
    ),
  },
  {
    key: "recipientEmail",
    header: "Email",
    sortable: true,
    className: "max-w-56",
    render: (o: OrderRow) => (
      <span
        className="block max-w-56 truncate text-sm text-muted-foreground"
        title={o.recipientEmail ?? undefined}
      >
        {o.recipientEmail ?? "Not set"}
      </span>
    ),
  },
  {
    key: "ysws",
    header: "YSWS",
    sortable: true,
    getSortValue: (o: OrderRow) => o.ysws?.name ?? o.org.name,
    render: (o: OrderRow) => o.ysws?.name ?? o.org.name,
  },
  {
    key: "currentState",
    header: "State",
    sortable: true,
    render: (o: OrderRow) => (
      <StatusBadge variant={mapOrderStateToVariant(o.currentState)} />
    ),
  },
  {
    key: "status",
    header: "Fulfillment",
    sortable: true,
    render: (o: OrderRow) => (
      <StatusBadge variant={mapFulfillmentStatusToVariant(o.status)} />
    ),
  },
];

export default function AdminOrdersClient({
  initialOrders,
  initialYswses,
  canViewPII,
  initialNow,
}: {
  initialOrders: OrderRow[];
  initialYswses: { id: string; name: string }[];
  canViewPII: boolean;
  initialNow: string;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [yswsFilter, setYswsFilter] = useState("");
  const [fulfillmentFilter, setFulfillmentFilter] = useState("");
  const [needsAttentionFilter, setNeedsAttentionFilter] = useState(false);

  const filteredOrders = useMemo(() => {
    return initialOrders.filter((o) => {
      const name = (o.recipientName ?? "").toLowerCase();
      const email = (o.recipientEmail ?? "").toLowerCase();
      const id = o.id.toLowerCase();
      const matchesSearch =
        !search ||
        name.includes(search.toLowerCase()) ||
        email.includes(search.toLowerCase()) ||
        id.includes(search.toLowerCase());
      const matchesStatus =
        !statusFilter || o.currentState === statusFilter;
      const matchesYsws = !yswsFilter || o.ysws?.id === yswsFilter;
      const matchesFulfillment = !fulfillmentFilter || o.status === fulfillmentFilter;
      const matchesNeedsAttention =
        !needsAttentionFilter ||
        NEEDS_ATTENTION_STATES.includes(o.currentState);
      return (
        matchesSearch &&
        matchesStatus &&
        matchesYsws &&
        matchesFulfillment &&
        matchesNeedsAttention
      );
    });
  }, [initialOrders, search, statusFilter, yswsFilter, fulfillmentFilter, needsAttentionFilter]);

  const hasActiveFilters = Boolean(
    search || statusFilter || yswsFilter || fulfillmentFilter || needsAttentionFilter,
  );

  const handleFilterChange = (values: Record<string, string>) => {
    if (values.search !== undefined) setSearch(values.search);
    if (values.status !== undefined) {
      setStatusFilter(
        values.status === "needs-attention" ? "" : values.status,
      );
      setNeedsAttentionFilter(values.status === "needs-attention");
    }
    if (values.ysws !== undefined) setYswsFilter(values.ysws);
    if (values.fulfillment !== undefined) setFulfillmentFilter(values.fulfillment);
  };

  const handleClearFilters = () => {
    setSearch("");
    setStatusFilter("");
    setYswsFilter("");
    setFulfillmentFilter("");
    setNeedsAttentionFilter(false);
  };

  const summary = useMemo(() => {
    const weekAgo = new Date(initialNow).getTime() - 7 * 24 * 60 * 60 * 1000;
    const counts = new Map<string, number>();
    let thisWeek = 0;
    for (const o of initialOrders) {
      counts.set(o.currentState, (counts.get(o.currentState) ?? 0) + 1);
      if (new Date(o.createdAt).getTime() >= weekAgo) thisWeek += 1;
    }
    const items = STATE_OPTIONS.map((s) => ({
      key: s.value,
      label: s.label,
      count: counts.get(s.value) ?? 0,
    })).filter((s) => s.count > 0);
    const needsAttention = NEEDS_ATTENTION_STATES.reduce((n, s) => n + (counts.get(s) ?? 0), 0);
    return {
      thisWeek,
      items,
      needsAttention,
      delivered: counts.get("DELIVERED") ?? 0,
      errors: counts.get("ERROR") ?? 0,
    };
  }, [initialOrders, initialNow]);

  const stateSelectOptions = [
    { value: "needs-attention", label: "Needs attention" },
    ...STATE_OPTIONS,
  ];

  return (
    <>
      <PageHeader
        title="Passport orders"
        description={`${filteredOrders.length} of ${initialOrders.length} orders.`}
        actions={
          <Button render={<Link href="/admin/create-order" />}>
            <PlusIcon />
            Create passport order
          </Button>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile label="Total orders" value={initialOrders.length} icon={PackageIcon} />
        <MetricTile
          label="Created this week"
          value={summary.thisWeek}
          hint="last 7 days"
          icon={ClockIcon}
        />
        <MetricTile
          label="Needs attention"
          value={summary.needsAttention}
          hint={summary.errors > 0 ? `${summary.errors} in error` : "details, drafting or error"}
          icon={AlertTriangleIcon}
          tone={summary.errors > 0 ? "danger" : summary.needsAttention > 0 ? "warning" : "default"}
        />
        <MetricTile
          label="Delivered"
          value={summary.delivered}
          icon={CheckCircle2Icon}
          tone="success"
        />
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-4">
          <FilterBar
            filters={[
              {
                key: "search",
                label: "Search",
                type: "search",
                placeholder: canViewPII ? "Name, email, order ID" : "Email or order ID",
              },
              {
                key: "status",
                label: "State",
                type: "select",
                options: stateSelectOptions,
              },
              {
                key: "ysws",
                label: "YSWS",
                type: "select",
                options: initialYswses.map((y) => ({ value: y.id, label: y.name })),
              },
              {
                key: "fulfillment",
                label: "Fulfillment",
                type: "select",
                options: [
                  { value: "PENDING", label: "Pending" },
                  { value: "CONFIRMED", label: "Confirmed" },
                  { value: "SHIPPED", label: "Shipped" },
                ],
              },
            ]}
            values={{
              search,
              status: needsAttentionFilter ? "needs-attention" : statusFilter,
              ysws: yswsFilter,
              fulfillment: fulfillmentFilter,
            }}
            onChange={handleFilterChange}
            onClear={handleClearFilters}
            hasActiveFilters={hasActiveFilters}
          />

          <DataTable
            columns={COLUMNS}
            data={filteredOrders}
            rowKey="id"
            emptyMessage="No orders found."
            showPagination
            pageSize={50}
            initialSortKey="createdAt"
            initialSortDirection="desc"
          />
        </div>
        <BreakdownCard
          title="Orders by state"
          description="Across every order you can see."
          items={summary.items}
          emptyLabel="No orders yet."
        />
      </div>
    </>
  );
}

const NEEDS_ATTENTION_STATES = [
  "AWAITING_RECIPIENT_DETAILS",
  "RECIPIENT_DETAILS_RECEIVED",
  "DRAFTING",
  "ERROR",
];
