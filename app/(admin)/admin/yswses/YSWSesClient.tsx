"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { PlusIcon } from "lucide-react";
import PageHeader from "@/components/console/page-header";
import DataTable from "@/components/console/data-table";
import FilterBar from "@/components/console/filter-bar";
import StatusBadge from "@/components/console/status-badge";
import { mapYSWSActiveToVariant } from "@/components/console/status-variant";
import { Button } from "@/components/ui/button";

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
    </>
  );
}
