"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Building2Icon, PackageIcon, PlusIcon, PowerIcon, UsersIcon } from "lucide-react";
import PageHeader from "@/components/console/page-header";
import DataTable from "@/components/console/data-table";
import FilterBar from "@/components/console/filter-bar";
import StatusBadge from "@/components/console/status-badge";
import { mapYSWSActiveToVariant } from "@/components/console/status-variant";
import MetricTile from "@/components/console/MetricTile";
import { Button } from "@/components/ui/button";
import BreakdownCard from "@/components/console/BreakdownCard";

type YSWSRow = {
  id: string;
  name: string;
  slug: string;
  org: { id: string; name: string } | null;
  isActive: boolean;
  _count: { orders: number; organizerMemberships: number };
};

export default function AdminYSWSesClient({
  initialYSWSes,
}: {
  initialYSWSes: YSWSRow[];
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const filteredYSWSes = useMemo(() => {
    return initialYSWSes.filter((y) => {
      const name = (y.name ?? "").toLowerCase();
      const slug = (y.slug ?? "").toLowerCase();
      const matchesSearch =
        !search ||
        name.includes(search.toLowerCase()) ||
        slug.includes(search.toLowerCase());
      const matchesStatus =
        !statusFilter ||
        (statusFilter === "active" && y.isActive) ||
        (statusFilter === "inactive" && !y.isActive);
      return matchesSearch && matchesStatus;
    });
  }, [initialYSWSes, search, statusFilter]);

  const hasActiveFilters = Boolean(search || statusFilter);

  const handleFilterChange = (values: Record<string, string>) => {
    if (values.search !== undefined) setSearch(values.search);
    if (values.status !== undefined) setStatusFilter(values.status);
  };

  const handleClearFilters = () => {
    setSearch("");
    setStatusFilter("");
  };

  const summary = useMemo(() => {
    let active = 0;
    let withOrders = 0;
    let organizers = 0;
    for (const y of initialYSWSes) {
      if (y.isActive) active += 1;
      if (y._count.orders > 0) withOrders += 1;
      organizers += y._count.organizerMemberships;
    }
    const items = [...initialYSWSes]
      .filter((y) => y._count.orders > 0)
      .sort((a, b) => b._count.orders - a._count.orders)
      .slice(0, 10)
      .map((y) => ({ key: y.id, label: y.name, count: y._count.orders }));
    return { active, withOrders, organizers, items };
  }, [initialYSWSes]);

  return (
    <>
      <PageHeader
        title="YSWS organisations"
        description={`${filteredYSWSes.length} of ${initialYSWSes.length} registered.`}
        actions={
          <Button render={<Link href="/admin/register-organizer" />}>
            <PlusIcon />
            Register YSWS
          </Button>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile label="YSWSes" value={initialYSWSes.length} icon={Building2Icon} />
        <MetricTile
          label="Active"
          value={summary.active}
          hint={`${initialYSWSes.length - summary.active} inactive`}
          icon={PowerIcon}
          tone="success"
        />
        <MetricTile
          label="With orders"
          value={summary.withOrders}
          hint="at least one passport order"
          icon={PackageIcon}
        />
        <MetricTile label="Organizer seats" value={summary.organizers} icon={UsersIcon} />
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-4">
          <FilterBar
            filters={[
              {
                key: "search",
                label: "Search",
                type: "search",
                placeholder: "Name or slug",
              },
              {
                key: "status",
                label: "Status",
                type: "select",
                options: [
                  { value: "active", label: "Active" },
                  { value: "inactive", label: "Inactive" },
                ],
              },
            ]}
            values={{ search, status: statusFilter }}
            onChange={handleFilterChange}
            onClear={handleClearFilters}
            hasActiveFilters={hasActiveFilters}
          />

          <DataTable
            columns={[
              {
                key: "name",
                header: "Name",
                sortable: true,
                render: (y: YSWSRow) => (
                  <Link
                    href={`/admin/yswses/${y.id}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {y.name}
                  </Link>
                ),
              },
              {
                key: "slug",
                header: "Slug",
                sortable: true,
                render: (y: YSWSRow) => (
                  <span className="font-mono text-sm text-muted-foreground">
                    {y.slug}
                  </span>
                ),
              },
              {
                key: "org",
                header: "Org",
                sortable: true,
                getSortValue: (y: YSWSRow) => y.org?.name ?? null,
                render: (y: YSWSRow) => y.org?.name ?? "Not set",
              },
              {
                key: "isActive",
                header: "Active",
                sortable: true,
                render: (y: YSWSRow) => (
                  <StatusBadge
                    variant={mapYSWSActiveToVariant(y.isActive)}
                    label={y.isActive ? "Yes" : "No"}
                  />
                ),
              },
              {
                key: "organizers",
                header: "Organisers",
                align: "right",
                getSortValue: (y: YSWSRow) => y._count.organizerMemberships,
                sortable: true,
                render: (y: YSWSRow) => (
                  <span className="tabular-nums">{y._count.organizerMemberships}</span>
                ),
              },
              {
                key: "orders",
                header: "Orders",
                align: "right",
                getSortValue: (y: YSWSRow) => y._count.orders,
                sortable: true,
                render: (y: YSWSRow) => (
                  <span className="tabular-nums">{y._count.orders}</span>
                ),
              },
            ]}
            data={filteredYSWSes}
            rowKey="id"
            emptyMessage="No YSWSes found."
            showPagination
            pageSize={50}
            initialSortKey="name"
            initialSortDirection="asc"
          />
        </div>
        <BreakdownCard
          title="Orders by YSWS"
          description="Busiest programs first."
          items={summary.items}
          emptyLabel="No orders placed yet."
        />
      </div>
    </>
  );
}
