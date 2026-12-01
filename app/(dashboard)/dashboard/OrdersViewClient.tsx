"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import DataTable from "@/components/console/data-table";
import FilterBar from "@/components/console/filter-bar";
import StatusBadge from "@/components/console/status-badge";
import { mapOrderStateToVariant } from "@/components/console/status-variant";
import {
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type Row = {
  id: string;
  recipientName: string | null;
  recipientEmail: string | null;
  currentState: string;
  totalQuantity: number;
  createdAt: string;
  note: string | null;
  createdBy: string | null;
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

export default function OrdersViewClient({
  rows,
  title,
  description,
  searchPlaceholder = "Recipient name or email",
  pageSize = 25,
  viewAllHref,
  viewAllLabel = "View all",
}: {
  rows: Row[];
  title?: string;
  description?: string;
  searchPlaceholder?: string;
  pageSize?: number;
  viewAllHref?: string;
  viewAllLabel?: string;
}) {
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState("");

  const filtered = useMemo(() => {
    return rows.filter((o) => {
      const name = (o.recipientName ?? "").toLowerCase();
      const email = (o.recipientEmail ?? "").toLowerCase();
      const matchesSearch =
        !search ||
        name.includes(search.toLowerCase()) ||
        email.includes(search.toLowerCase());
      const matchesState = !stateFilter || o.currentState === stateFilter;
      return matchesSearch && matchesState;
    });
  }, [rows, search, stateFilter]);

  const hasActiveFilters = Boolean(search || stateFilter);

  return (
    <Card className="gap-0 overflow-hidden py-0">
      {(title || description || viewAllHref) && (
        <CardHeader className="border-b py-4">
          {title && <CardTitle>{title}</CardTitle>}
          {description && <CardDescription>{description}</CardDescription>}
          {viewAllHref && (
            <CardAction>
              <Link
                href={viewAllHref}
                className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                {viewAllLabel}
              </Link>
            </CardAction>
          )}
        </CardHeader>
      )}
      <div className="border-b p-3">
        <FilterBar
          filters={[
            {
              key: "search",
              label: "Search",
              type: "search",
              placeholder: searchPlaceholder,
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
            if (values.status !== undefined) setStateFilter(values.status);
          }}
          onClear={() => {
            setSearch("");
            setStateFilter("");
          }}
          hasActiveFilters={hasActiveFilters}
          className="!mb-0"
        />
      </div>
      <DataTable
        className="rounded-none border-0"
        columns={[
          {
            key: "recipientName",
            header: "Recipient",
            sortable: true,
            render: (o: Row) => (
              <div>
                <span className="font-medium">{o.recipientName ?? "Not set"}</span>
                {o.recipientEmail && (
                  <span className="block text-xs text-muted-foreground">
                    {o.recipientEmail}
                  </span>
                )}
              </div>
            ),
          },
          {
            key: "currentState",
            header: "Status",
            sortable: true,
            render: (o: Row) => (
              <StatusBadge variant={mapOrderStateToVariant(o.currentState)} />
            ),
          },
          {
            key: "totalQuantity",
            header: "Qty",
            align: "right",
            sortable: true,
            render: (o: Row) => (
              <span className="tabular-nums">{o.totalQuantity}</span>
            ),
          },
          {
            key: "createdBy",
            header: "Created by",
            sortable: true,
            render: (o: Row) => (
              <span className="text-muted-foreground">
                {o.createdBy ?? "Not set"}
              </span>
            ),
          },
          {
            key: "createdAt",
            header: "Created",
            sortable: true,
            className: "whitespace-nowrap",
            render: (o: Row) => dateLabel(o.createdAt),
          },
          {
            key: "note",
            header: "Note",
            render: (o: Row) =>
              o.note ? (
                <span className="block max-w-64 truncate text-sm text-muted-foreground">
                  {o.note}
                </span>
              ) : (
                <span className="text-muted-foreground">Not set</span>
              ),
          },
        ]}
        data={filtered}
        rowKey="id"
        emptyMessage="No orders found."
        showPagination
        pageSize={pageSize}
        initialSortKey="createdAt"
        initialSortDirection="desc"
        footerHint={`Total ${rows.length} order${rows.length === 1 ? "" : "s"}`}
      />
    </Card>
  );
}
