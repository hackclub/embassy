"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { PlusIcon } from "lucide-react";
import PageHeader from "@/components/console/page-header";
import DataTable from "@/components/console/data-table";
import FilterBar from "@/components/console/filter-bar";
import StatusBadge from "@/components/console/status-badge";
import { mapUserRoleToVariant } from "@/components/console/status-variant";
import { Button } from "@/components/ui/button";

type OrganizerRow = {
  id: string;
  user: {
    id: string;
    /**
     * Legal name, and PII: the query above only selects it for a superadmin
     * caller, so it is null here for everyone else and the Name column falls
     * through to the email. Do not widen that select without re-checking.
     */
    name: string | null;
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
      const name = (m.user.name ?? "").toLowerCase();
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
            getSortValue: (m: OrganizerRow) => m.user.name ?? m.user.email,
            render: (m: OrganizerRow) => (
              <Link
                href={`/admin/users/${m.user.id}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {m.user.name ?? m.user.email}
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
                {m.user.email ?? "—"}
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
    </>
  );
}
