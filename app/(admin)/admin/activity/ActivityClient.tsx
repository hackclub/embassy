"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/console/page-header";
import DataTable from "@/components/console/data-table";
import FilterBar from "@/components/console/filter-bar";
import { Badge } from "@/components/ui/badge";

type AuditRow = {
  id: string;
  createdAt: string;
  action: string;
  entityType: string;
  entityId: string;
  actorId: string;
  actorName: string;
  actorType: string | null;
  description: string | null;
};

function datetimeLabel(d: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(d));
}

const ENTITY_HREF: Record<string, (id: string) => string> = {
  PassportOrder: (id) => `/admin/orders/${id}`,
  User: (id) => `/admin/users/${id}`,
  Submission: (id) => `/admin/submissions/${id}`,
};

export default function AdminActivityClient({
  initialEvents,
}: {
  initialEvents: AuditRow[];
}) {
  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [actorTypeFilter, setActorTypeFilter] = useState("");

  const actions = useMemo(() => {
    const set = new Set(initialEvents.map((e) => e.action));
    return Array.from(set).sort();
  }, [initialEvents]);

  const actorTypes = useMemo(() => {
    const set = new Set(
      initialEvents
        .map((e) => e.actorType)
        .filter((t): t is string => Boolean(t)),
    );
    return Array.from(set).sort();
  }, [initialEvents]);

  const filteredEvents = useMemo(() => {
    return initialEvents.filter((e) => {
      const haystack =
        `${e.entityId} ${e.actorName} ${e.description ?? ""}`.toLowerCase();
      const matchesSearch = !search || haystack.includes(search.toLowerCase());
      const matchesAction = !actionFilter || e.action === actionFilter;
      const matchesActorType = !actorTypeFilter || e.actorType === actorTypeFilter;
      return matchesSearch && matchesAction && matchesActorType;
    });
  }, [initialEvents, search, actionFilter, actorTypeFilter]);

  const hasActiveFilters = Boolean(search || actionFilter || actorTypeFilter);

  return (
    <>
      <PageHeader
        title="Audit log"
        description="Every administrative and system action, newest first."
      />

      <FilterBar
        filters={[
          {
            key: "search",
            label: "Search",
            type: "search",
            placeholder: "Entity, actor, description…",
          },
          {
            key: "action",
            label: "Action",
            type: "select",
            options: actions.map((a) => ({ value: a, label: a.replace(/_/g, " ") })),
          },
          {
            key: "actorType",
            label: "Actor type",
            type: "select",
            options: actorTypes.map((t) => ({ value: t, label: t })),
          },
        ]}
        values={{ search, action: actionFilter, actorType: actorTypeFilter }}
        onChange={(values) => {
          if (values.search !== undefined) setSearch(values.search);
          if (values.action !== undefined) setActionFilter(values.action);
          if (values.actorType !== undefined) setActorTypeFilter(values.actorType);
        }}
        onClear={() => {
          setSearch("");
          setActionFilter("");
          setActorTypeFilter("");
        }}
        hasActiveFilters={hasActiveFilters}
      />

      <DataTable
        columns={[
          {
            key: "createdAt",
            header: "When",
            sortable: true,
            className: "whitespace-nowrap",
            render: (e: AuditRow) => datetimeLabel(e.createdAt),
          },
          {
            key: "action",
            header: "Action",
            sortable: true,
            render: (e: AuditRow) => (
              <Badge
                variant="secondary"
                className="font-normal normal-case tracking-normal"
              >
                {e.action.replace(/_/g, " ").toLowerCase()}
              </Badge>
            ),
          },
          {
            key: "entityId",
            header: "Entity",
            sortable: true,
            getSortValue: (e: AuditRow) => `${e.entityType} ${e.entityId}`,
            render: (e: AuditRow) => {
              const href = ENTITY_HREF[e.entityType]?.(e.entityId);
              const label = (
                <>
                  <span className="text-muted-foreground">
                    {e.entityType}{" "}
                  </span>
                  <span className="font-mono">{e.entityId.slice(0, 8)}…</span>
                </>
              );
              return href ? (
                <Link
                  href={href}
                  className="text-sm underline-offset-4 hover:underline"
                >
                  {label}
                </Link>
              ) : (
                <span className="text-sm">{label}</span>
              );
            },
          },
          {
            key: "actorName",
            header: "Actor",
            sortable: true,
            render: (e: AuditRow) => (
              <>
                <span className="font-medium">{e.actorName}</span>
                <span className="block text-xs text-muted-foreground">
                  {e.actorType ?? "—"}
                </span>
              </>
            ),
          },
          {
            key: "description",
            header: "Details",
            render: (e: AuditRow) => (
              <span className="line-clamp-2 text-muted-foreground">
                {e.description ?? "—"}
              </span>
            ),
          },
        ]}
        data={filteredEvents}
        rowKey="id"
        emptyMessage="No actions recorded yet."
        showPagination
        pageSize={50}
        initialSortKey="createdAt"
        initialSortDirection="desc"
      />
    </>
  );
}
