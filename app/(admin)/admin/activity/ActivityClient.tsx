"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/console/page-header";
import DataTable from "@/components/console/data-table";
import FilterBar from "@/components/console/filter-bar";
import { Badge } from "@/components/ui/badge";
import { ActivityBreakdown, ActivityTiles, summarizeActivity } from "./ActivitySummary";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Json = unknown;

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
  beforeValue: Json;
  afterValue: Json;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
};

type Amount = { amount: number; before?: number; after?: number; type?: string };

function creditAward(row: AuditRow): Amount | null {
  if (row.action !== "CREDITS_AWARDED" && row.action !== "CREDITS_ADJUSTED") return null;
  const v = row.afterValue;
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const rec = v as Record<string, unknown>;
  const amount = typeof rec.amount === "number" ? rec.amount : null;
  if (amount === null) return null;
  return {
    amount,
    before: typeof rec.balanceBefore === "number" ? rec.balanceBefore : undefined,
    after: typeof rec.balanceAfter === "number" ? rec.balanceAfter : undefined,
    type: typeof rec.type === "string" ? rec.type : undefined,
  };
}

function pretty(value: Json): string {
  if (value === null || value === undefined) return "Not recorded";
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2);
}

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
};

export default function AdminActivityClient({
  initialEvents,
  initialNow,
}: {
  initialEvents: AuditRow[];
  initialNow: string;
}) {
  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [actorTypeFilter, setActorTypeFilter] = useState("");
  const [open, setOpen] = useState<AuditRow | null>(null);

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
      const award = creditAward(e);
      const haystack =
        `${e.entityId} ${e.actorName} ${e.description ?? ""} ` +
        `${award ? `${award.amount} credits ${award.type ?? ""}` : ""}`.toLowerCase();
      const matchesSearch = !search || haystack.includes(search.toLowerCase());
      const matchesAction = !actionFilter || e.action === actionFilter;
      const matchesActorType = !actorTypeFilter || e.actorType === actorTypeFilter;
      return matchesSearch && matchesAction && matchesActorType;
    });
  }, [initialEvents, search, actionFilter, actorTypeFilter]);

  const hasActiveFilters = Boolean(search || actionFilter || actorTypeFilter);
  const summary = useMemo(
    () => summarizeActivity(initialEvents, initialNow),
    [initialEvents, initialNow],
  );

  return (
    <>
      <PageHeader
        title="Audit log"
        description="Every administrative and system action, newest first."
      />

      <ActivityTiles summary={summary} />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-4">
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
                      {e.actorType ?? "Not set"}
                    </span>
                  </>
                ),
              },
              {
                key: "amount",
                header: "Amount",
                sortable: true,
                getSortValue: (e: AuditRow) => creditAward(e)?.amount ?? 0,
                render: (e: AuditRow) => {
                  const award = creditAward(e);
                  if (!award) {
                    return <span className="text-muted-foreground">n/a</span>;
                  }
                  return (
                    <span className="font-medium tabular-nums">
                      {award.amount} credits
                      {award.after !== undefined && (
                        <span className="block text-xs font-normal text-muted-foreground">
                          balance {award.before ?? 0} to {award.after}
                        </span>
                      )}
                    </span>
                  );
                },
              },
              {
                key: "description",
                header: "Details",
                render: (e: AuditRow) => (
                  <button
                    type="button"
                    onClick={() => setOpen(e)}
                    className="line-clamp-2 w-full text-left text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                  >
                    {e.description ?? "Not set"}
                  </button>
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
        </div>
        <ActivityBreakdown summary={summary} />
      </div>

      <Dialog open={open !== null} onOpenChange={(next) => !next && setOpen(null)}>
        <DialogContent className="sm:max-w-2xl">
          {open && (
            <>
              <DialogHeader>
                <DialogTitle className="text-xl font-bold">
                  {open.action.replace(/_/g, " ").toLowerCase()}
                </DialogTitle>
                <DialogDescription>
                  {datetimeLabel(open.createdAt)}
                  {open.actorName && ` by ${open.actorName}`}
                  {open.actorType ? ` (${open.actorType})` : ""}
                </DialogDescription>
              </DialogHeader>

              <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                {creditAward(open) && (
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Credits
                    </dt>
                    <dd className="mt-1 text-lg font-semibold tabular-nums">
                      {creditAward(open)!.amount} credits
                      {creditAward(open)!.type && (
                        <span className="ml-2 text-sm font-normal text-muted-foreground">
                          {creditAward(open)!.type}
                        </span>
                      )}
                    </dd>
                    {creditAward(open)!.after !== undefined && (
                      <dd className="text-sm text-muted-foreground tabular-nums">
                        Balance went {creditAward(open)!.before ?? 0} to{" "}
                        {creditAward(open)!.after}
                      </dd>
                    )}
                  </div>
                )}
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Entity
                  </dt>
                  <dd className="mt-1 font-mono text-sm">
                    {open.entityType} {open.entityId}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Actor
                  </dt>
                  <dd className="mt-1 text-sm">
                    {open.actorName}
                    {open.actorId !== open.actorName && (
                      <span className="block font-mono text-xs text-muted-foreground">
                        {open.actorId}
                      </span>
                    )}
                  </dd>
                </div>
                {ENTITY_HREF[open.entityType] && (
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Related record
                    </dt>
                    <dd className="mt-1">
                      <Link
                        href={ENTITY_HREF[open.entityType]!(open.entityId)}
                        className="text-sm underline underline-offset-4"
                      >
                        Open {open.entityType.toLowerCase()}
                      </Link>
                    </dd>
                  </div>
                )}
                {open.description && (
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Description
                    </dt>
                    <dd className="mt-1 text-sm">{open.description}</dd>
                  </div>
                )}
                {open.ipAddress && (
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      IP address
                    </dt>
                    <dd className="mt-1 font-mono text-sm">{open.ipAddress}</dd>
                  </div>
                )}
                {open.requestId && (
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Request id
                    </dt>
                    <dd className="mt-1 font-mono text-sm break-all">
                      {open.requestId}
                    </dd>
                  </div>
                )}
                {open.userAgent && (
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      User agent
                    </dt>
                    <dd className="mt-1 font-mono text-xs break-all text-muted-foreground">
                      {open.userAgent}
                    </dd>
                  </div>
                )}
                <div className="sm:col-span-2">
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Before
                  </dt>
                  <dd className="mt-1">
                    <pre className="max-h-40 overflow-auto border bg-muted/40 p-3 font-mono text-xs break-all whitespace-pre-wrap">
                      {pretty(open.beforeValue)}
                    </pre>
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    After
                  </dt>
                  <dd className="mt-1">
                    <pre className="max-h-40 overflow-auto border bg-muted/40 p-3 font-mono text-xs break-all whitespace-pre-wrap">
                      {pretty(open.afterValue)}
                    </pre>
                  </dd>
                </div>
              </dl>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
