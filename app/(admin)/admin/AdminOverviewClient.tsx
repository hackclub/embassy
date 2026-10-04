"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRightIcon } from "lucide-react";
import DataTable from "@/components/console/data-table";
import FilterBar from "@/components/console/filter-bar";
import StatusBadge from "@/components/console/status-badge";
import { mapOrderStateToVariant } from "@/components/console/status-variant";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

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
}: {
  stats: {
    orgCount: number;
    orderCount: number;
    organizerCount: number;
    userCount: number;
  };
  recentOrders: OrderRow[];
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

  const statCards = [
    { label: "YSWS organisations", value: stats.orgCount, href: "/admin/yswses" },
    { label: "Organizers", value: stats.organizerCount, href: "/admin/organizers" },
    { label: "Passport orders", value: stats.orderCount, href: "/admin/orders" },
    { label: "Registered users", value: stats.userCount, href: "/admin/users" },
  ];

  return (
    <div className="space-y-6">
      {/* This page had no heading at all, so it was the one console route
          without an h1 (the hand-rolled raffle heading was the only other).
          Matches PageHeader's type so switching Overview -> a sub-page does not
          change the h1 size. */}
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Passport orders across every organisation you can see.
        </p>
      </div>
      <div className="ml-1 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4 sm:ml-2">
        {statCards.map((card) => (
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
  );
}
