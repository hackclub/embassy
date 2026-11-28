"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { DownloadIcon, LayersIcon, PackageCheckIcon, StoreIcon } from "lucide-react";
import { reopenShopOrdersAction } from "@/app/actions/fulfillment";
import { useToast } from "@/components/console/toaster";
import PageHeader from "@/components/console/page-header";
import { Button } from "@/components/ui/button";
import type { QueueName } from "@/lib/shop-queue";
import BulkBar from "./bulk-bar";
import GroupSummary from "./group-summary";
import OrderDrawer from "./order-drawer";
import QueuePagination from "./queue-pagination";
import QueueTable, { type SortKey } from "./queue-table";
import QueueToolbar from "./queue-toolbar";
import StatCards from "./stat-cards";
import StatusTabs from "./status-tabs";
import {
  displayName,
  downloadCsv,
  ordersToCsv,
  waitingDays,
  type QueueOrder,
  type QueueSummary,
  type StatusTab,
} from "./order-utils";

const emptyCopy: Record<StatusTab, string> = {
  PENDING: "No pending orders. Nice work.",
  FULFILLED: "Nothing has been delivered yet.",
  CANCELLED: "No cancelled orders.",
  ALL: "No orders match these filters.",
};

const headers: Record<QueueName, { title: string; description: string }> = {
  manual: {
    title: "Manual fulfillment",
    description: "Prizes we buy and ship ourselves. Mark each one shipped with what it cost, or send it as a grant if we can't source it.",
  },
  grants: {
    title: "Grant queue",
    description: "Grant prizes and orders sent as a grant instead. They go out together in the HCB card grant export.",
  },
  passports: {
    title: "Passports & IDs",
    description: "Passport and ID orders, kept apart from the prize queue.",
  },
};

type SortDirection = "asc" | "desc";

export default function FulfillmentQueueClient({
  queue,
  orders,
  summary,
  isSuperadmin,
  initialFilters,
  grantPanel,
}: {
  queue: QueueName;
  orders: QueueOrder[];
  summary: QueueSummary;
  isSuperadmin: boolean;
  initialFilters: { status?: string; item?: string; q?: string };
  grantPanel?: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const status = (searchParams.get("status") || initialFilters.status || "PENDING") as StatusTab;
  const itemFilter = searchParams.get("item") || initialFilters.item || "";
  const query = searchParams.get("q") || initialFilters.q || "";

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
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  const counts = {
    PENDING: summary.pending,
    FULFILLED: summary.fulfilled,
    CANCELLED: summary.cancelled,
    ALL: summary.total,
  };

  const items = useMemo(() => {
    const seen = new Map<string, string>();
    for (const order of orders) seen.set(order.item.id, order.item.name);
    return [...seen.entries()]
      .map(([value, label]) => ({ value, label }))
      .sort((first, second) => first.label.localeCompare(second.label));
  }, [orders]);

  const sorted = useMemo(() => {
    const term = query.trim().toLowerCase();
    const filtered = orders.filter((order) => {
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
    const direction = sort.direction === "asc" ? 1 : -1;
    const sortValue = (order: QueueOrder): string | number => {
      if (sort.key === "buyer") return displayName(order.user);
      if (sort.key === "item") return order.item.name;
      if (sort.key === "creditsSpent") return order.creditsSpent;
      if (sort.key === "age") return waitingDays(order.createdAt);
      return order.createdAt;
    };
    return filtered.sort((first, second) => {
      const firstValue = sortValue(first);
      const secondValue = sortValue(second);
      if (firstValue === secondValue) return 0;
      return (
        String(firstValue).localeCompare(String(secondValue), undefined, { numeric: true }) *
        direction
      );
    });
  }, [orders, status, itemFilter, query, sort]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);

  const selectedOrders = useMemo(
    () => sorted.filter((order) => selectedIds.includes(order.id)),
    [sorted, selectedIds],
  );
  const effectiveIds = selectedOrders.map((order) => order.id);
  const selectedPrizes = selectedOrders.reduce((sum, order) => sum + order.quantity, 0);
  const selectedCredits = selectedOrders.reduce((sum, order) => sum + order.creditsSpent, 0);

  const oldestPending = useMemo(() => {
    const pending = orders.filter((order) => order.status === "PENDING");
    if (pending.length === 0) return null;
    const oldest = pending.reduce((first, second) =>
      first.createdAt <= second.createdAt ? first : second,
    );
    return { id: oldest.id, buyer: displayName(oldest.user) };
  }, [orders]);

  const changeTab = (next: StatusTab) => {
    setParam("status", next === "PENDING" ? null : next);
    setPage(1);
    setSelectedIds([]);
    setSort({ key: "createdAt", direction: next === "PENDING" ? "asc" : "desc" });
  };

  const pendingIds = sorted.filter((order) => order.status === "PENDING").map((order) => order.id);
  const allPendingSelected =
    pendingIds.length > 0 && pendingIds.every((id) => effectiveIds.includes(id));

  const selectAllPending = () => {
    setSelectedIds((current) =>
      allPendingSelected
        ? current.filter((id) => !pendingIds.includes(id))
        : [...new Set([...current, ...pendingIds])],
    );
  };

  const exportCsv = () => {
    downloadCsv(
      `embassy-${queue}-${status.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`,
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
        toast({ title: "Couldn't undo.", description: result.error, tone: "danger" });
      }
    })();
  };

  return (
    <>
      <PageHeader
        title={headers[queue].title}
        description={headers[queue].description}
        backHref="/admin/shop"
        backLabel="Shop"
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => setGroupByItem((current) => !current)}
              aria-pressed={groupByItem}
            >
              <LayersIcon aria-hidden="true" />
              Group by item
            </Button>
            <Button variant="outline" onClick={exportCsv} disabled={sorted.length === 0}>
              <DownloadIcon aria-hidden="true" />
              Export view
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
        onShowOldest={() => {
          const order = orders.find((candidate) => candidate.id === oldestPending?.id);
          if (order) setDetailOrder(order);
        }}
      />

      {grantPanel}

      {groupByItem && <GroupSummary orders={sorted} />}

      <div className="mt-6 flex flex-col gap-3">
        <StatusTabs status={status} counts={counts} onChange={changeTab} />

        <QueueToolbar
          searchDraft={searchDraft}
          onSearchDraftChange={(value) => {
            setSearchDraft(value);
            setPage(1);
          }}
          onSearchCommit={(value) => setParam("q", value || null)}
          items={items}
          itemFilter={itemFilter}
          onItemFilterChange={(value) => {
            setPage(1);
            setParam("item", value);
          }}
          onClear={() => {
            setSearchDraft("");
            setParam("q", null);
            setParam("item", null);
            setPage(1);
          }}
          hasActiveFilters={Boolean(query || itemFilter)}
          shownCount={sorted.length}
          totalCount={orders.length}
        />

        {sorted.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border py-12 text-center">
            <PackageCheckIcon aria-hidden="true" className="mx-auto size-6 text-muted-foreground/50" />
            <p className="mt-2 text-sm text-muted-foreground">{emptyCopy[status]}</p>
          </div>
        ) : (
          <>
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
            <QueuePagination
              page={safePage}
              totalPages={totalPages}
              pageSize={pageSize}
              onPageChange={(next) => setPage(Math.min(totalPages, Math.max(1, next)))}
              onPageSizeChange={(next) => {
                setPageSize(next);
                setPage(1);
              }}
            />
          </>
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
        key={detailOrder?.id ?? "closed"}
        order={detailOrder}
        open={detailOrder !== null}
        onOpenChange={(open) => {
          if (!open) setDetailOrder(null);
        }}
        isSuperadmin={isSuperadmin}
      />
    </>
  );
}
