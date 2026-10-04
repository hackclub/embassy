"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ageTone, MetaTag, StatusPill } from "@/components/console/status-pill";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronsUpDownIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  displayName,
  formatDate,
  initialsFor,
  relativeAge,
  waitingDays,
  type QueueOrder,
  type OrderStatus,
  type StatusTab,
} from "./order-utils";
import RowActions from "./row-actions";

export type SortKey = "createdAt" | "buyer" | "item" | "creditsSpent" | "age";
type SortDirection = "asc" | "desc";

const STATUS_TONE = {
  PENDING: "warning",
  FULFILLED: "success",
  CANCELLED: "neutral",
} as const;

const STATUS_LABEL = {
  PENDING: "Pending",
  FULFILLED: "Delivered",
  CANCELLED: "Cancelled",
} as const;

/**
 * The queue table.
 *
 * Built inline rather than via the shared `DataTable` because it needs row
 * activation (drawer), keyboard traversal, shift-click ranges, sticky header
 * and pinned edge columns — all of which would turn that component into a
 * configuration surface nobody could read. The other admin pages still use
 * `DataTable` unchanged.
 */
export default function QueueTable({
  orders,
  selectedIds,
  onSelectionChange,
  onOpenDetail,
  isSuperadmin,
  sort,
  onSortChange,
  page,
  pageSize,
  selectedCount,
  prizeCount,
  onSelectAllPending,
  onClearSelection,
}: {
  orders: QueueOrder[];
  selectedIds: string[];
  onSelectionChange: (ids: string[]) => void;
  onOpenDetail: (order: QueueOrder) => void;
  isSuperadmin: boolean;
  sort: { key: SortKey; direction: SortDirection };
  onSortChange: (sort: { key: SortKey; direction: SortDirection }) => void;
  page: number;
  pageSize: number;
  selectedCount: number;
  prizeCount: number;
  onSelectAllPending: () => void;
  onClearSelection: () => void;
}) {
  const [lastToggledIndex, setLastToggledIndex] = useState<number | null>(null);
  // State, not a ref: the roving tabindex is rendered from this, and writing a
  // ref triggers no re-render -- so the DOM focus would move to the new row
  // while React still believed row 0 was active, and the next unrelated render
  // would reconcile `tabIndex` against that stale value.
  const [activeId, setActiveId] = useState<string | null>(null);
  const pageRows = useMemo(
    () => orders.slice(page * pageSize, page * pageSize + pageSize),
    [orders, page, pageSize],
  );

  const toggleSort = (key: SortKey) => {
    onSortChange(
      sort.key === key
        ? { key, direction: sort.direction === "asc" ? "desc" : "asc" }
        : { key, direction: key === "createdAt" || key === "age" ? "asc" : "desc" },
    );
  };

  const toggleRow = useCallback(
    (orderId: string, index: number, shiftKey: boolean) => {
      const isSelected = selectedIds.includes(orderId);
      let next: string[];

      if (shiftKey && lastToggledIndex !== null) {
        // Range select between the last click and this one.
        const [from, to] =
          lastToggledIndex < index
            ? [lastToggledIndex, index]
            : [index, lastToggledIndex];
        const range = pageRows.slice(from, to + 1).map((o) => o.id);
        next = isSelected
          ? selectedIds.filter((id) => !range.includes(id))
          : [...new Set([...selectedIds, ...range])];
      } else {
        next = isSelected
          ? selectedIds.filter((id) => id !== orderId)
          : [...selectedIds, orderId];
      }

      setLastToggledIndex(index);
      onSelectionChange(next);
    },
    [lastToggledIndex, onSelectionChange, pageRows, selectedIds],
  );

  const selectableIds = useMemo(
    () => orders.filter((o) => o.status === "PENDING").map((o) => o.id),
    [orders],
  );
  const allSelected =
    selectableIds.length > 0 && selectableIds.every((id) => selectedIds.includes(id));

  const toggleAll = onSelectAllPending;

  /**
   * Arrow keys walk the visible page, Enter opens the drawer, Space toggles the
   * row. Only one row is tabbable at a time (roving tabindex) so Tab moves out
   * of the table rather than through 25 rows.
   */
  const handleRowKeyDown = (
    event: React.KeyboardEvent<HTMLTableRowElement>,
    index: number,
    order: QueueOrder,
  ) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const nextIndex = event.key === "ArrowDown" ? index + 1 : index - 1;
      const nextRow = pageRows[nextIndex];
      if (!nextRow) return;
      setActiveId(nextRow.id);
      document
        .getElementById(`queue-row-${nextRow.id}`)
        ?.focus();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      onOpenDetail(order);
      return;
    }
    if (event.key === " ") {
      event.preventDefault();
      toggleRow(order.id, index, event.shiftKey);
    }
  };

  return (
    <div className="rounded-sm border">
      {/*
        Select-all is scoped to the filtered view rather than the visible page,
        so it says so. Without the count an admin can't tell whether they're
        about to post 12 orders or 120.
      */}
      {selectedCount > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-muted/40 px-3 py-2">
          <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
            {selectedCount} order{selectedCount === 1 ? "" : "s"} selected ·{" "}
            {prizeCount} prize{prizeCount === 1 ? "" : "s"} to post
          </p>
          {selectableIds.length > pageRows.length && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={onSelectAllPending}
            >
              Select all {selectableIds.length} pending in this view
            </Button>
          )}
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={onClearSelection}
            className="ml-auto"
          >
            Clear selection
          </Button>
        </div>
      )}
      <div className="max-h-[70vh] overflow-auto">
        <Table>
          {/* Opaque, not blurred: translucency lets rows show through a sticky
              header, and blur isn't in the standard. */}
          <TableHeader className="sticky top-0 z-10 bg-govuk-grey-1">
            <TableRow className="hover:bg-transparent">
              <TableHead className="h-9 w-10">
                <SelectionCheckbox
                  label="Select all pending orders in this view"
                  checked={allSelected}
                  indeterminate={
                    !allSelected &&
                    selectableIds.some((id) => selectedIds.includes(id))
                  }
                  onChange={toggleAll}
                />
              </TableHead>
              <SortableHead
                label="Ordered"
                active={sort.key === "createdAt"}
                direction={sort.direction}
                onClick={() => toggleSort("createdAt")}
                className="w-28"
              />
              <SortableHead
                label="Buyer"
                active={sort.key === "buyer"}
                direction={sort.direction}
                onClick={() => toggleSort("buyer")}
                className="min-w-44"
              />
              <SortableHead
                label="Prize"
                active={sort.key === "item"}
                direction={sort.direction}
                onClick={() => toggleSort("item")}
              />
              <TableHead className="h-9 text-right">
                <SortableHead
                  label="Credits"
                  active={sort.key === "creditsSpent"}
                  direction={sort.direction}
                  onClick={() => toggleSort("creditsSpent")}
                  align="right"
                />
              </TableHead>
              <SortableHead
                label="Age"
                active={sort.key === "age"}
                direction={sort.direction}
                onClick={() => toggleSort("age")}
                className="w-24"
              />
              <TableHead className="h-9 w-28">Status</TableHead>
              <TableHead className="h-9 sticky right-0 w-44 bg-govuk-grey-1 text-right">
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pageRows.map((order, index) => {
              const selected = selectedIds.includes(order.id);
              const isActive = activeId === null
                ? index === 0
                : activeId === order.id;
              const age = waitingDays(order.createdAt);

              return (
                <TableRow
                  key={order.id}
                  id={`queue-row-${order.id}`}
                  // Rows are activatable, so they're focusable and expose it.
                  tabIndex={isActive ? 0 : -1}
                  // No `aria-selected`: this is a plain `table`, and a row may
                  // only carry that state inside a grid/treegrid. The selection
                  // is a native checkbox with its own accessible name, which is
                  // where the state belongs.
                  onClick={() => onOpenDetail(order)}
                  onKeyDown={(e) => handleRowKeyDown(e, index, order)}
                  className={cn(
                    "group h-9 cursor-pointer transition-colors",
                    selected
                      ? "bg-status-info-bg hover:bg-status-info-bg"
                      : "hover:bg-muted/50",
                    // A `tr` isn't matched by the base focus rule, and the grey
                    // --ring at 60% was ~1.9:1 on white. The blue edge is 4.6:1.
                    "focus-visible:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-govuk-blue",
                  )}
                >
                  <TableCell className="w-10 py-1">
                    <span onClick={(e) => e.stopPropagation()}>
                      <SelectionCheckbox
                        label={`Select ${order.item.name} for ${displayName(order.user)}`}
                        checked={selected}
                        disabled={order.status !== "PENDING"}
                        onChange={(e) =>
                          toggleRow(
                            order.id,
                            index,
                            (e.nativeEvent as MouseEvent).shiftKey,
                          )
                        }
                      />
                    </span>
                  </TableCell>
                  <TableCell className="py-1 text-sm whitespace-nowrap text-muted-foreground">
                    {formatDate(order.createdAt)}
                  </TableCell>
                  <TableCell className="py-1">
                    <div className="flex items-center gap-2">
                      <Avatar size="sm">
                        <AvatarFallback className="text-[10px]">
                          {initialsFor(order.user?.name ?? null, order.user?.email ?? null)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {displayName(order.user)}
                        </p>
                        {order.user?.email && (
                          <p className="truncate text-xs text-muted-foreground">
                            {order.user.email}
                          </p>
                        )}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="py-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm">{order.item.name}</span>
                      <MetaTag>× {order.quantity}</MetaTag>
                      {order.item.category && (
                        <MetaTag className="hidden sm:inline-flex">
                          {order.item.category}
                        </MetaTag>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="py-1 text-right text-sm tabular-nums">
                    {order.creditsSpent}
                  </TableCell>
                  <TableCell className="py-1">
                    {order.status === "PENDING" ? (
                      <StatusPill tone={ageTone(age)}>
                        {relativeAge(order.createdAt)}
                      </StatusPill>
                    ) : (
                      <span className="text-sm text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="py-1">
                    <StatusPill tone={STATUS_TONE[order.status]}>
                      {STATUS_LABEL[order.status]}
                    </StatusPill>
                  </TableCell>
                  <TableCell
                    // Pinned, so it paints over the cells scrolling beneath it
                    // and therefore over the row's own hover tint — which left a
                    // seam. `group-*` re-tints it in step with the row.
                    className={cn(
                      "sticky right-0 py-1",
                      selected
                        ? "bg-status-info-bg group-hover:bg-status-info-bg"
                        : "bg-popover group-hover:bg-muted/50 group-focus-visible:bg-muted/60",
                    )}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {order.status === "CANCELLED" ? (
                      <span className="text-xs text-muted-foreground">
                        {order.cancelledAt ? formatDate(order.cancelledAt) : "—"}
                      </span>
                    ) : (
                      <RowActions
                        order={order}
                        isSuperadmin={isSuperadmin}
                        onOpenDetail={onOpenDetail}
                      />
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function SortableHead({
  label,
  active,
  direction,
  onClick,
  className,
  align,
}: {
  label: string;
  active: boolean;
  direction: SortDirection;
  onClick: () => void;
  className?: string;
  align?: "right";
}) {
  return (
    <TableHead
      className={cn("h-9 whitespace-nowrap", className)}
      aria-sort={
        active ? (direction === "asc" ? "ascending" : "descending") : "none"
      }
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={cn(
          "-ml-2 h-7 gap-1 px-2 text-xs font-semibold",
          align === "right" && "-mr-2 ml-auto",
        )}
        onClick={onClick}
      >
        {label}
        {active ? (
          direction === "asc" ? (
            <ArrowUpIcon className="size-3.5" aria-hidden="true" />
          ) : (
            <ArrowDownIcon className="size-3.5" aria-hidden="true" />
          )
        ) : (
          <ChevronsUpDownIcon className="size-3.5 opacity-50" aria-hidden="true" />
        )}
      </Button>
    </TableHead>
  );
}

/**
 * `indeterminate` has no JSX attribute — it only exists as a DOM property, so
 * it has to be assigned through a ref.
 */
export function SelectionCheckbox({
  label,
  checked,
  indeterminate = false,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);

  // Ref callback rather than useEffect: cheaper, and runs before paint.
  const attachRef = (node: HTMLInputElement | null) => {
    ref.current = node;
    if (node) node.indeterminate = indeterminate;
  };

  return (
    <input
      ref={attachRef}
      type="checkbox"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={onChange}
      className="size-4 accent-govuk-black disabled:cursor-not-allowed disabled:opacity-40"
    />
  );
}

export type { StatusTab, OrderStatus };
