"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/console/page-header";
import DataTable from "@/components/console/data-table";
import FilterBar from "@/components/console/filter-bar";
import StatusBadge from "@/components/console/status-badge";
import { mapUserRoleToVariant } from "@/components/console/status-variant";
import { ROLE_LABEL } from "@/lib/roles";

type UserRow = {
  id: string;
  name: string | null;
  email: string | null;
  role: string;
  slackId: string | null;
  hcaId: string | null;
  createdAt: string;
  _count: { createdOrders: number; orgs: number };
};

export default function AdminUsersClient({
  initialUsers,
  canViewPII,
}: {
  initialUsers: UserRow[];
  /**
   * Whether the caller may see legal names. `name` arrives null for anyone
   * else, so this only drives the search placeholder and the fallback label —
   * the value itself was already withheld by the server query.
   */
  canViewPII: boolean;
}) {
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");

  const filteredUsers = useMemo(() => {
    return initialUsers.filter((u) => {
      // `name` is null unless the caller is a superadmin, in which case this arm
      // is inert — email search still works for an admin.
      const name = (u.name ?? "").toLowerCase();
      const email = (u.email ?? "").toLowerCase();
      const matchesSearch =
        !search ||
        name.includes(search.toLowerCase()) ||
        email.includes(search.toLowerCase());
      const matchesRole = !roleFilter || u.role === roleFilter;
      return matchesSearch && matchesRole;
    });
  }, [initialUsers, search, roleFilter]);

  const hasActiveFilters = Boolean(search || roleFilter);

  const handleFilterChange = (values: Record<string, string>) => {
    if (values.search !== undefined) setSearch(values.search);
    if (values.role !== undefined) setRoleFilter(values.role);
  };

  const handleClearFilters = () => {
    setSearch("");
    setRoleFilter("");
  };

  function dateLabel(d: string) {
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(d));
  }

  return (
    <>
      <PageHeader
        title="Users & roles"
        description={`${filteredUsers.length} of ${initialUsers.length} registered accounts.`}
      />

      <FilterBar
        filters={[
          {
            key: "search",
            label: "Search",
            type: "search",
            placeholder: canViewPII ? "Name or email" : "Email",
          },
          {
            key: "role",
            label: "Global role",
            type: "select",
            options: [
              { value: "PARTICIPANT", label: "Participant" },
              { value: "ORGANIZER", label: "Organizer" },
              { value: "ADMIN", label: "Admin" },
              { value: "SUPERADMIN", label: "Superadmin" },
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
            getSortValue: (u: UserRow) => u.name ?? u.email,
            render: (u: UserRow) => (
              <Link
                href={`/admin/users/${u.id}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {u.name ?? u.email ?? "Unnamed"}
              </Link>
            ),
          },
          {
            key: "email",
            header: "Email",
            sortable: true,
            render: (u: UserRow) => (
              <span className="text-muted-foreground">{u.email ?? "—"}</span>
            ),
          },
          {
            key: "role",
            header: "Global role",
            sortable: true,
            render: (u: UserRow) => (
              <StatusBadge
                variant={mapUserRoleToVariant(u.role)}
                label={ROLE_LABEL[u.role as keyof typeof ROLE_LABEL]}
              />
            ),
          },
          {
            key: "slackId",
            header: "Slack",
            render: (u: UserRow) =>
              u.slackId ? (
                <span className="font-mono text-xs">{u.slackId}</span>
              ) : (
                "—"
              ),
          },
          {
            key: "hcaId",
            header: "HCA",
            render: (u: UserRow) =>
              u.hcaId ? (
                <span className="font-mono text-xs">{u.hcaId}</span>
              ) : (
                "—"
              ),
          },
          {
            key: "createdOrders",
            header: "Orders created",
            align: "right",
            sortable: true,
            getSortValue: (u: UserRow) => u._count.createdOrders,
            render: (u: UserRow) => (
              <span className="tabular-nums">{u._count.createdOrders}</span>
            ),
          },
          {
            key: "orgs",
            header: "Orgs",
            align: "right",
            sortable: true,
            getSortValue: (u: UserRow) => u._count.orgs,
            render: (u: UserRow) => (
              <span className="tabular-nums">{u._count.orgs}</span>
            ),
          },
          {
            key: "createdAt",
            header: "Joined",
            sortable: true,
            className: "whitespace-nowrap",
            render: (u: UserRow) => dateLabel(u.createdAt),
          },
        ]}
        data={filteredUsers}
        rowKey="id"
        emptyMessage="No users found."
        showPagination
        pageSize={50}
        initialSortKey="createdAt"
        initialSortDirection="desc"
      />
    </>
  );
}
