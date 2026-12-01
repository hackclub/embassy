"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  FlagIcon,
  PackageCheckIcon,
  PackageIcon,
  UsersIcon,
  UsersRoundIcon,
} from "lucide-react";
import DataTable from "@/components/console/data-table";
import MetricTile, { type MetricTone } from "@/components/console/MetricTile";
import FilterBar from "@/components/console/filter-bar";
import PageHeader from "@/components/console/page-header";
import StatusBadge from "@/components/console/status-badge";
import { mapOrderStateToVariant } from "@/components/console/status-variant";

type OrderRow = {
  id: string;
  recipientName: string | null;
  org: { name: string };
  ysws: { name: string } | null;
  currentState: string;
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

function dateLabel(d: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(d));
}

export default function AdminOverviewClient({
  stats,
  recentOrders,
  trend,
  queues,
  attention,
}: {
  stats: {
    orgCount: number;
    orderCount: number;
    organizerCount: number;
    userCount: number;
    pendingFulfillmentCount: number;
  };
  recentOrders: OrderRow[];
  trend: React.ReactNode;
  queues: React.ReactNode;
  attention: React.ReactNode;
}) {
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState("");

  const ordersData = useMemo(() => {
    return recentOrders.filter((o) => {
      const name = (o.recipientName ?? "").toLowerCase();
      const id = o.id.toLowerCase();
      const matchesSearch =
        !search ||
        name.includes(search.toLowerCase()) ||
        id.includes(search.toLowerCase());
      const matchesState = !stateFilter || o.currentState === stateFilter;
      return matchesSearch && matchesState;
    });
  }, [recentOrders, search, stateFilter]);

  const hasActiveFilters = Boolean(search || stateFilter);

  const tiles: {
    label: string;
    value: number;
    href: string;
    icon: React.ComponentType<{ className?: string }>;
    tone?: MetricTone;
  }[] = [
    {
      label: "Waiting to ship",
      value: stats.pendingFulfillmentCount,
      href: "/admin/shop/fulfillment",
      icon: PackageCheckIcon,
      tone: stats.pendingFulfillmentCount > 0 ? "warning" : "default",
    },
    { label: "Passport orders", value: stats.orderCount, href: "/admin/orders", icon: PackageIcon },
    { label: "Organizers", value: stats.organizerCount, href: "/admin/organizers", icon: UsersRoundIcon },
    { label: "YSWS organisations", value: stats.orgCount, href: "/admin/yswses", icon: FlagIcon },
    { label: "Registered users", value: stats.userCount, href: "/admin/users", icon: UsersIcon },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        className="mb-0"
        title="Overview"
        description="What needs a person today, and the latest passport orders."
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {tiles.map((tile) => (
          <MetricTile
            key={tile.label}
            label={tile.label}
            value={tile.value.toLocaleString("en-GB")}
            href={tile.href}
            icon={tile.icon}
            tone={tile.tone}
          />
        ))}
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="order-2 min-w-0 space-y-6 xl:order-1">
          {trend}
          <DataTable
            toolbar={
              <div className="flex w-full flex-wrap items-center gap-2">
                <FilterBar
                  filters={[
                    {
                      key: "search",
                      label: "Search",
                      type: "search",
                      placeholder: "Recipient or order ID",
                    },
                    {
                      key: "status",
                      label: "State",
                      type: "select",
                      options: STATE_OPTIONS,
                    },
                  ]}
                  values={{ search, status: stateFilter }}
                  onChange={(values) => {
                    if (values.search !== undefined) setSearch(values.search);
                    if (values.status !== undefined)
                      setStateFilter(values.status);
                  }}
                  onClear={() => {
                    setSearch("");
                    setStateFilter("");
                  }}
                  hasActiveFilters={hasActiveFilters}
                  className="!mb-0 min-w-0 flex-1"
                />
                <Link
                  href="/admin/orders"
                  className="shrink-0 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  All orders
                </Link>
              </div>
            }
            columns={[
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
                render: (o: OrderRow) =>
                  o.recipientName ? (
                    <Link
                      href={`/admin/orders/${o.id}`}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {o.recipientName}
                    </Link>
                  ) : (
                    <Link
                      href={`/admin/orders/${o.id}`}
                      className="text-muted-foreground italic underline-offset-4 hover:underline"
                    >
                      Unnamed
                    </Link>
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
            ]}
            data={ordersData}
            rowKey="id"
            emptyMessage="No orders found."
            showPagination
            pageSize={10}
            initialSortKey="createdAt"
            initialSortDirection="desc"
            footerHint={`Showing the ${recentOrders.length} most recent orders`}
          />
        </div>
        <div className="order-1 min-w-0 space-y-6 xl:order-2">
          {queues}
          {attention}
        </div>
      </div>
    </div>
  );
}
