"use client";

import { useCallback, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
  DownloadIcon,
  LayersIcon,
  PackageCheckIcon,
  SearchIcon,
  StoreIcon,
  XIcon,
} from "lucide-react";
import { reopenShopOrdersAction } from "@/app/actions/fulfillment";
import { useToast } from "@/components/console/toaster";
import { MetaTag } from "@/components/console/status-pill";
import { cn } from "@/lib/utils";
import PageHeader from "@/components/console/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import BulkBar from "./bulk-bar";
import OrderDrawer from "./order-drawer";
import QueueTable, { type SortKey } from "./queue-table";
import StatCards from "./stat-cards";
import {
  displayName,
  downloadCsv,
  ordersToCsv,
  relativeAge,
  waitingDays,
  type QueueOrder,
  type QueueSummary,
  type StatusTab,
} from "./order-utils";

const ALL = "__all__";
const PAGE_SIZES = [25, 50, 100];

const TABS: { value: StatusTab; label: string }[] = [
  { value: "PENDING", label: "Pending" },
  { value: "FULFILLED", label: "Delivered" },
  { value: "CANCELLED", label: "Cancelled" },
  { value: "ALL", label: "All" },
];

const EMPTY_COPY: Record<StatusTab, string> = {
  PENDING: "No pending orders. Nice work.",
  FULFILLED: "Nothing has been delivered yet.",
  CANCELLED: "No cancelled orders.",
  ALL: "No orders match these filters.",
};

type SortDirection = "asc" | "desc";

export default function FulfillmentQueueClient({
  orders,
  summary,
  isSuperadmin,
  initialFilters,
}: {
  orders: QueueOrder[];
  summary: QueueSummary;
  isSuperadmin: boolean;
  initialFilters: { status?: string; item?: string; q?: string };
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  // Tabs and filters live in the URL so the view survives a refresh and can be
  // linked to. readParams is the single source of truth; local state only
  // exists for things that don't belong in a shareable link.
  const readParam = useCallback(
    (key: string) => searchParams.get(key) ?? "",
    [searchParams],
  );

  const status = (readParam("status") || initialFilters.status || "PENDING") as StatusTab;
  const itemFilter = readParam("item") || initialFilters.item || "";
  const query = readParam("q") || initialFilters.q || "";

  const [searchDraft, setSearchDraft] = useState(query);
  const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection }>({
    key: "createdAt",
    direction: "asc",
  });
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [detailOrder, setDetailOrder] = useState<QueueOrder | null>(null);
  const [groupByItem, setGroupByItem] = useState(false);

  const setParam = useCallback(
    (key: string, value: string | null) => {
      const next = new URLSearchParams(searchParams.toString());
      if (value) next.set(key, value);
      else next.delete(key);
      // Replace rather than push: typing in the search box shouldn't fill the
      // back button with one entry per keystroke.
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  const counts = useMemo(
    () => ({
      PENDING: summary.pending,
      FULFILLED: summary.fulfilled,
      CANCELLED: summary.cancelled,
      ALL: summary.total,
    }),
    [summary],
  );

  const items = useMemo(() => {
    const seen = new Map<string, string>();
    for (const order of orders) seen.set(order.item.id, order.item.name);
    return [...seen.entries()]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [orders]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return orders.filter((order) => {
      const matchesStatus = status === "ALL" || order.status === status;
      const matchesItem = !itemFilter || order.item.id === itemFilter;
      const matchesQuery =
        !term ||
        order.id.toLowerCase().includes(term) ||
        displayName(order.user).toLowerCase().includes(term) ||
        (order.user?.email ?? "").toLowerCase().includes(term) ||
        order.item.name.toLowerCase().includes(term);
      return matchesStatus && matchesItem && matchesQuery;
    });
  }, [orders, status, itemFilter, query]);

  // The tab is the work list, so its default order is longest-waiting first.
  // Switching to a history tab flips to newest-first, which is how you read
  // what already happened.
  const sorted = useMemo(() => {
    const direction = sort.direction === "asc" ? 1 : -1;
    const value = (order: QueueOrder): string | number => {
      switch (sort.key) {
        case "buyer":
          return displayName(order.user);
        case "item":
          return order.item.name;
        case "creditsSpent":
          return order.creditsSpent;
        case "age":
          return waitingDays(order.createdAt);
        default:
          return order.createdAt;
      }
    };
    return [...filtered].sort((a, b) => {
      const aVal = value(a);
      const bVal = value(b);
      if (aVal === bVal) return 0;
      return String(aVal).localeCompare(String(bVal), undefined, {
        numeric: true,
      }) * direction;
    });
  }, [filtered, sort]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);

  // The selection that is actually actionable. `selectedIds` can outlive the
  // current view: a bulk deliver revalidates and the rows leave the PENDING
  // tab, and changing the item/status/search filter hides rows that are still
  // selected. Deriving the counts from `sorted` while dispatching the raw
  // `selectedIds` meant the confirmation dialog could describe a different
  // action than the one that ran -- e.g. "Refund 5 orders? returns 0 credits"
  // immediately before refunding 5 real orders. Intersect so the count, the
  // credit total and the posted ids are always the same set.
  const visibleIds = useMemo(() => new Set(sorted.map((o) => o.id)), [sorted]);
  const effectiveIds = useMemo(
    () => selectedIds.filter((id) => visibleIds.has(id)),
    [selectedIds, visibleIds],
  );
  const selectedOrders = useMemo(
    () => sorted.filter((o) => effectiveIds.includes(o.id)),
    [sorted, effectiveIds],
  );
  const selectedPrizes = selectedOrders.reduce((n, o) => n + o.quantity, 0);
  const selectedCredits = selectedOrders.reduce((n, o) => n + o.creditsSpent, 0);

  const oldestPending = useMemo(() => {
    const pending = orders.filter((o) => o.status === "PENDING");
    if (pending.length === 0) return null;
    const oldest = pending.reduce((a, b) =>
      a.createdAt <= b.createdAt ? a : b,
    );
    return { id: oldest.id, buyer: displayName(oldest.user) };
  }, [orders]);

  const changeTab = (next: StatusTab) => {
    setParam("status", next === "PENDING" ? null : next);
    setPage(1);
    setSelectedIds([]);
    // Pending reads oldest-first; history reads newest-first.
    setSort({
      key: "createdAt",
      direction: next === "PENDING" ? "asc" : "desc",
    });
  };

  const clearFilters = () => {
    setSearchDraft("");
    setParam("q", null);
    setParam("item", null);
    setPage(1);
  };

  const hasActiveFilters = Boolean(query || itemFilter);

  /**
   * Header checkbox covers the whole filtered view, not just the visible page:
   * "post everything in Pending" is the common case for this queue, and a
   * page-limited select-all would silently leave half the queue behind.
   */
  const pendingIds = useMemo(
    () => sorted.filter((o) => o.status === "PENDING").map((o) => o.id),
    [sorted],
  );
  const allPendingSelected =
    pendingIds.length > 0 && pendingIds.every((id) => effectiveIds.includes(id));

  const selectAllPending = () => {
    if (allPendingSelected) {
      setSelectedIds((current) => current.filter((id) => !pendingIds.includes(id)));
    } else {
      setSelectedIds((current) => [...new Set([...current, ...pendingIds])]);
    }
  };

  const showOldest = () => {
    const order = orders.find((o) => o.id === oldestPending?.id);
    if (order) setDetailOrder(order);
  };

  const exportCsv = () => {
    downloadCsv(
      `embassy-fulfillment-${status.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`,
      ordersToCsv(sorted),
    );
    toast({
      title: "CSV exported.",
      description: `${sorted.length} order${sorted.length === 1 ? "" : "s"} in the current view.`,
    });
  };

  const undoReopen = (ids: string[]) => {
    const body = new FormData();
    for (const id of ids) body.append("orderId", id);
    void (async () => {
      const result = await reopenShopOrdersAction(undefined, body);
      if (result?.error) {
        toast({
          title: "Couldn't undo.",
          description: result.error,
          tone: "danger",
        });
      }
    })();
  };

  return (
    <>
      <PageHeader
        title="Fulfillment queue"
        description="Prize orders bought with credits. Claim a batch once it's posted, or refund it if it can't be fulfilled."
        backHref="/admin/shop"
        backLabel="Shop"
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => setGroupByItem((v) => !v)}
              aria-pressed={groupByItem}
            >
              <LayersIcon aria-hidden="true" />
              Group by item
            </Button>
            <Button variant="outline" onClick={exportCsv} disabled={sorted.length === 0}>
              <DownloadIcon aria-hidden="true" />
              Export CSV
            </Button>
            <Button variant="outline" render={<a href="/admin/shop" />}>
              <StoreIcon aria-hidden="true" />
              Manage items
            </Button>
          </>
        }
      />

      <StatCards
        summary={summary}
        oldestPending={oldestPending}
        onShowPending={() => changeTab("PENDING")}
        onShowOldest={showOldest}
      />

      {groupByItem && <GroupSummary orders={sorted} />}

      <div className="mt-6 flex flex-col gap-3">
        {/*
          Toggle buttons, not a tablist. These filter one table in place — there
          is no tabpanel for `aria-controls` to point at — so `role="tab"` would
          promise the APG's arrow-key roving focus that this component does not
          implement. `aria-pressed` states the same thing honestly and matches
          the category chips in the buyer shop's ShopGrid.
        */}
        <div
          role="group"
          aria-label="Order status"
          className="flex flex-wrap items-center gap-1 rounded-sm bg-muted p-1"
        >
          {TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              aria-pressed={status === tab.value}
              onClick={() => changeTab(tab.value)}
              className={
                // No shadow on the active tab: the console has one elevation
                // level and this isn't it. A border marks it instead, and the
                // inactive tabs carry a transparent one so nothing shifts.
                // Focus styling is left to the base layer, which draws GOV.UK's
                // yellow outline over a black edge — 3:1, where the grey --ring
                // on white was not.
                status === tab.value
                  ? "inline-flex h-7 items-center gap-1.5 rounded-sm border border-govuk-border bg-background px-2.5 text-sm font-medium text-foreground transition-colors"
                  : "inline-flex h-7 items-center gap-1.5 rounded-sm border border-transparent px-2.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
              }
            >
              {tab.label}
              <span
                className={cn(
                  "rounded-sm px-1 text-xs tabular-nums text-muted-foreground",
                  status === tab.value && "bg-muted",
                )}
              >
                {counts[tab.value]}
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-52 flex-1 sm:max-w-72">
            <SearchIcon
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            {/* The placeholder is a hint, not a name — a placeholder disappears
                the moment you type, which fails 3.3.2 (Labels or Instructions). */}
            <label htmlFor="queue-search" className="sr-only">
              Search orders by buyer, email, item or order ID
            </label>
            <Input
              id="queue-search"
              type="search"
              value={searchDraft}
              onChange={(e) => {
                setSearchDraft(e.target.value);
                setPage(1);
              }}
              onBlur={() => setParam("q", searchDraft.trim() || null)}
              onKeyDown={(e) => {
                if (e.key === "Enter") setParam("q", searchDraft.trim() || null);
              }}
              placeholder="Buyer, email, item, order ID"
              className="pr-8 pl-8"
            />
            {searchDraft && (
              <button
                type="button"
                onClick={() => {
                  setSearchDraft("");
                  setParam("q", null);
                }}
                className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <XIcon className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <Select
            items={[
              { value: ALL, label: "All items" },
              ...items,
            ]}
            value={itemFilter || ALL}
            onValueChange={(value) => {
              setPage(1);
              setParam("item", value === ALL ? null : value);
            }}
          >
            <SelectTrigger
              className="w-auto min-w-40"
              aria-label="Filter by item"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All items</SelectItem>
              {items.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={clearFilters}
            disabled={!hasActiveFilters}
          >
            Clear
          </Button>

          <span className="ml-auto text-xs text-muted-foreground">
            {sorted.length} of {orders.length} orders
          </span>
        </div>

        {sorted.length === 0 ? (
          <div className="rounded-sm border border-dashed py-12 text-center">
            <PackageCheckIcon
              aria-hidden="true"
              className="mx-auto size-6 text-muted-foreground/50"
            />
            <p className="mt-2 text-sm text-muted-foreground">
              {EMPTY_COPY[status]}
            </p>
          </div>
        ) : (
          <QueueTable
            orders={sorted}
            selectedIds={effectiveIds}
            onSelectionChange={setSelectedIds}
            onOpenDetail={setDetailOrder}
            isSuperadmin={isSuperadmin}
            sort={sort}
            onSortChange={(next) => {
              setSort(next);
              setPage(1);
            }}
            selectedCount={selectedOrders.length}
            prizeCount={selectedPrizes}
            onSelectAllPending={selectAllPending}
            onClearSelection={() => setSelectedIds([])}
            page={safePage - 1}
            pageSize={pageSize}
          />
        )}

        {sorted.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <label htmlFor="queue-page-size">Rows</label>
              <Select
                items={PAGE_SIZES.map((n) => ({
                  value: String(n),
                  label: String(n),
                }))}
                value={String(pageSize)}
                onValueChange={(value) => {
                  setPageSize(Number(value));
                  setPage(1);
                }}
              >
                <SelectTrigger
                  id="queue-page-size"
                  size="sm"
                  className="w-auto"
                  aria-label="Rows per page"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZES.map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-1">
              <span className="mr-2 text-xs tabular-nums text-muted-foreground">
                Page {safePage} of {totalPages}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={safePage === 1}
                onClick={() => setPage(1)}
                aria-label="First page"
              >
                <ChevronsLeftIcon aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={safePage === 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
              >
                <ChevronLeftIcon aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={safePage === totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Next page"
              >
                <ChevronRightIcon aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={safePage === totalPages}
                onClick={() => setPage(totalPages)}
                aria-label="Last page"
              >
                <ChevronsRightIcon aria-hidden="true" />
              </Button>
            </div>
          </div>
        )}
      </div>

      <BulkBar
        selectedIds={effectiveIds}
        credits={selectedCredits}
        prizeCount={selectedPrizes}
        onClear={() => setSelectedIds([])}
        onReopen={undoReopen}
      />

      <OrderDrawer
        // Remount per order so the drawer's local state (the fulfilment note,
        // the refund dialog) initialises from the new order instead of being
        // carried over from the previously opened one.
        key={detailOrder?.id ?? "closed"}
        order={detailOrder}
        open={detailOrder !== null}
        onOpenChange={(open) => {
          if (!open) setDetailOrder(null);
        }}
        isSuperadmin={isSuperadmin}
      />

      {/* Prize totals for the current view — what to physically pick and post. */}
      {groupByItem && selectedOrders.length === 0 && (
        <p className="sr-only" aria-live="polite">
          {selectedPrizes} prizes selected
        </p>
      )}
    </>
  );
}

/**
 * "Group by item" summary: one line per prize with the unit count, so a run to
 * the post office is a packing list rather than 25 table rows.
 */
function GroupSummary({ orders }: { orders: QueueOrder[] }) {
  const groups = useMemo(() => {
    const map = new Map<string, { name: string; units: number; orders: number; category: string | null }>();
    for (const order of orders) {
      const existing = map.get(order.item.id);
      if (existing) {
        existing.units += order.quantity;
        existing.orders += 1;
      } else {
        map.set(order.item.id, {
          name: order.item.name,
          units: order.quantity,
          orders: 1,
          category: order.item.category,
        });
      }
    }
    return [...map.values()].sort((a, b) => b.units - a.units);
  }, [orders]);

  if (groups.length === 0) return null;

  const totalUnits = groups.reduce((n, g) => n + g.units, 0);

  return (
    <div className="mt-4 rounded-sm border bg-card p-3">
      <p className="text-xs font-medium text-muted-foreground">
        Pick and pack · {totalUnits} item{totalUnits === 1 ? "" : "s"} across{" "}
        {groups.length} prize{groups.length === 1 ? "" : "s"}
      </p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {groups.map((group) => (
          <li
            key={group.name}
            className="flex items-center gap-2 rounded-sm border px-2 py-1"
          >
            <span className="text-sm">{group.name}</span>
            {group.category && <MetaTag>{group.category}</MetaTag>}
            <span className="text-sm font-medium tabular-nums">
              × {group.units}
            </span>
            <span className="text-xs text-muted-foreground">
              {group.orders} order{group.orders === 1 ? "" : "s"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export { relativeAge };
