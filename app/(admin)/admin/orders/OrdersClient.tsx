"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { PlusIcon } from "lucide-react";
import PageHeader from "@/components/console/page-header";
import DataTable from "@/components/console/data-table";
import FilterBar from "@/components/console/filter-bar";
import StatusBadge from "@/components/console/status-badge";
import {
  mapOrderStateToVariant,
  mapFulfillmentStatusToVariant,
} from "@/components/console/status-variant";
import { Button } from "@/components/ui/button";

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

/** Hoisted so COLUMNS can live at module scope. */
const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

function dateLabel(d: string) {
  return dateFormatter.format(new Date(d));
}

/**
 * Hoisted to module scope so the array identity is stable across renders.
 * DataTable's sort memo depends on `columns`, and an inline literal here made
 * that identity change every render, so the memo never hit and each keystroke
 * in the filter bar re-sorted the full result set.
 */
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
        {o.recipientEmail ?? "—"}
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
}: {
  initialOrders: OrderRow[];
  initialYswses: { id: string; name: string }[];
  /**
   * Whether the caller may see recipient legal names. `recipientName` arrives
   * null for anyone else, so this only drives the search placeholder and the
   * fallback label — the value itself was already withheld by the server query.
   */
  canViewPII: boolean;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [yswsFilter, setYswsFilter] = useState("");
  const [fulfillmentFilter, setFulfillmentFilter] = useState("");
  const [needsAttentionFilter, setNeedsAttentionFilter] = useState(false);

  const filteredOrders = useMemo(() => {
    return initialOrders.filter((o) => {
      // `recipientName` is null unless the caller is a superadmin, so this arm is
      // inert for an admin and email/order-ID search still works.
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
    </>
  );
}

const NEEDS_ATTENTION_STATES = [
  "AWAITING_RECIPIENT_DETAILS",
  "RECIPIENT_DETAILS_RECEIVED",
  "DRAFTING",
  "ERROR",
];
