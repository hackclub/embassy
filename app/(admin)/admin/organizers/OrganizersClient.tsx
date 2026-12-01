"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Building2Icon, CrownIcon, PlusIcon, UsersIcon } from "lucide-react";
import PageHeader from "@/components/console/page-header";
import DataTable from "@/components/console/data-table";
import FilterBar from "@/components/console/filter-bar";
import StatusBadge from "@/components/console/status-badge";
import { mapUserRoleToVariant } from "@/components/console/status-variant";
import MetricTile from "@/components/console/MetricTile";
import { Button } from "@/components/ui/button";
import BreakdownCard from "@/components/console/BreakdownCard";

type OrganizerRow = {
  id: string;
  user: {
    id: string;
    name: string;
    email: string | null;
    role: string;
  };
  org: { id: string; name: string };
  role: string;
};

export default function AdminOrganizersClient({
  initialOrganizers,
}: {
  initialOrganizers: OrganizerRow[];
}) {
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");

  const filteredOrganizers = useMemo(() => {
    return initialOrganizers.filter((m) => {
      const name = m.user.name.toLowerCase();
      const email = (m.user.email ?? "").toLowerCase();
      const matchesSearch =
        !search ||
        name.includes(search.toLowerCase()) ||
        email.includes(search.toLowerCase());
      const matchesRole = !roleFilter || m.role === roleFilter;
      return matchesSearch && matchesRole;
    });
  }, [initialOrganizers, search, roleFilter]);

  const hasActiveFilters = Boolean(search || roleFilter);

  const handleFilterChange = (values: Record<string, string>) => {
    if (values.search !== undefined) setSearch(values.search);
    if (values.role !== undefined) setRoleFilter(values.role);
  };

  const handleClearFilters = () => {
    setSearch("");
    setRoleFilter("");
  };

  const summary = useMemo(() => {
    const perOrg = new Map<string, { label: string; count: number }>();
    const people = new Set<string>();
    let owners = 0;
    for (const m of initialOrganizers) {
      people.add(m.user.id);
      if (m.role === "OWNER") owners += 1;
      const entry = perOrg.get(m.org.id) ?? { label: m.org.name, count: 0 };
      entry.count += 1;
      perOrg.set(m.org.id, entry);
    }
    const items = [...perOrg.entries()]
      .map(([key, entry]) => ({ key, ...entry }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);
    return { owners, people: people.size, orgs: perOrg.size, items };
  }, [initialOrganizers]);

  return (
    <>
      <PageHeader
        title="Organizers"
        description={`${filteredOrganizers.length} of ${initialOrganizers.length} organizers across all YSWSes.`}
        actions={
          <Button render={<Link href="/admin/register-organizer" />}>
            <PlusIcon />
            Register organizer
          </Button>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile label="Memberships" value={initialOrganizers.length} icon={UsersIcon} />
        <MetricTile label="People" value={summary.people} hint="distinct organizers" icon={UsersIcon} />
        <MetricTile label="Owners" value={summary.owners} icon={CrownIcon} />
        <MetricTile label="YSWS orgs" value={summary.orgs} hint="with at least one organizer" icon={Building2Icon} />
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-4">
          <FilterBar
            filters={[
              {
                key: "search",
                label: "Search",
                type: "search",
                placeholder: "Name or email",
              },
              {
                key: "role",
                label: "Org role",
                type: "select",
                options: [
                  { value: "OWNER", label: "Owner" },
                  { value: "ORGANIZER", label: "Organizer" },
                ],
              },
            ]}
            values={{ search, role: roleFilter }}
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
                getSortValue: (m: OrganizerRow) => m.user.name,
                render: (m: OrganizerRow) => (
                  <Link
                    href={`/admin/users/${m.user.id}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {m.user.name}
                  </Link>
                ),
              },
              {
                key: "email",
                header: "Email",
                sortable: true,
                getSortValue: (m: OrganizerRow) => m.user.email,
                render: (m: OrganizerRow) => (
                  <span className="text-muted-foreground">
                    {m.user.email ?? "Not set"}
                  </span>
                ),
              },
              {
                key: "userRole",
                header: "Global role",
                sortable: true,
                getSortValue: (m: OrganizerRow) => m.user.role,
                render: (m: OrganizerRow) => (
                  <StatusBadge
                    variant={mapUserRoleToVariant(m.user.role)}
                    label={m.user.role.charAt(0) + m.user.role.slice(1).toLowerCase()}
                  />
                ),
              },
              {
                key: "role",
                header: "Org role",
                sortable: true,
                render: (m: OrganizerRow) => (
                  <StatusBadge
                    variant={m.role === "OWNER" ? "in-progress" : "ready"}
                    label={m.role === "OWNER" ? "Owner" : "Organizer"}
                  />
                ),
              },
              {
                key: "org",
                header: "YSWS org",
                sortable: true,
                getSortValue: (m: OrganizerRow) => m.org.name,
                render: (m: OrganizerRow) => (
                  <Link
                    href={`/admin/yswses/${m.org.id}`}
                    className="underline-offset-4 hover:underline"
                  >
                    {m.org.name}
                  </Link>
                ),
              },
            ]}
            data={filteredOrganizers}
            rowKey="id"
            emptyMessage="No organizers found."
            showPagination
            pageSize={50}
            initialSortKey="org"
            initialSortDirection="asc"
          />
        </div>
        <BreakdownCard
          title="Organizers per org"
          description="Largest teams first."
          items={summary.items}
          emptyLabel="No organizers yet."
        />
      </div>
    </>
  );
}
