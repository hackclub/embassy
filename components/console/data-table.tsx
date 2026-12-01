"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
  ChevronsUpDownIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

type SortDirection = "asc" | "desc";

const collator = new Intl.Collator(undefined, { numeric: true });

type Column<T> = {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  className?: string;
  sortable?: boolean;
  align?: "left" | "center" | "right";
  getSortValue?: (row: T) => string | number | null | undefined;
};

type DataTableProps<T> = {
  columns: Column<T>[];
  data: T[];
  emptyMessage?: string;
  rowKey?: string;
  className?: string;
  initialSortKey?: string;
  initialSortDirection?: SortDirection;
  showPagination?: boolean;
  pageSize?: number;
  toolbar?: React.ReactNode;
  footerHint?: string;
  selectable?: boolean;
  selectedIds?: string[];
  onSelectionChange?: (ids: string[]) => void;
};

export default function DataTable<T>({
  columns,
  data,
  emptyMessage = "No data.",
  rowKey = "id",
  className = "",
  initialSortKey,
  initialSortDirection = "desc",
  showPagination = false,
  pageSize = 25,
  toolbar,
  footerHint,
  selectable = false,
  selectedIds = [],
  onSelectionChange,
}: DataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(initialSortKey ?? null);
  const [sortDirection, setSortDirection] = useState<SortDirection>(
    initialSortDirection,
  );
  const [currentPage, setCurrentPage] = useState(1);

  const handleSort = (key: string) => {
    const column = columns.find((c) => c.key === key);
    if (!column?.sortable) return;

    if (sortKey === key) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDirection("asc");
    }
    setCurrentPage(1);
  };

  const sortedData = useMemo(() => {
    if (!sortKey) return data;
    const column = columns.find((c) => c.key === sortKey);
    if (!column?.sortable) return data;

    return [...data].sort((a, b) => {
      const aVal = column.getSortValue
        ? column.getSortValue(a)
        : (a as Record<string, unknown>)[sortKey];
      const bVal = column.getSortValue
        ? column.getSortValue(b)
        : (b as Record<string, unknown>)[sortKey];

      if (aVal === bVal) return 0;
      if (aVal === null || aVal === undefined) return 1;
      if (bVal === null || bVal === undefined) return -1;

      const comparison = collator.compare(String(aVal), String(bVal));
      return sortDirection === "asc" ? comparison : -comparison;
    });
  }, [data, sortKey, sortDirection, columns]);

  const totalPages = Math.max(1, Math.ceil(sortedData.length / pageSize));
  const paginatedData = useMemo(() => {
    if (!showPagination) return sortedData;
    const start = (currentPage - 1) * pageSize;
    return sortedData.slice(start, start + pageSize);
  }, [sortedData, showPagination, currentPage, pageSize]);

  const pageIds = useMemo(
    () =>
      paginatedData.map(
        (row) => (row as Record<string, unknown>)[rowKey] as string,
      ),
    [paginatedData, rowKey],
  );

  if (data.length === 0) {
    return (
      <div
        className={cn(
          "rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground",
          className,
        )}
      >
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className={cn("rounded-lg border", className)}>
      {toolbar && (
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          {toolbar}
        </div>
      )}
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              {selectable && (
                <TableHead className="h-9 w-10">
                  <SelectionCheckbox
                    label="Select every order on this page"
                    checked={pageIds.every((id) => selectedIds.includes(id))}
                    indeterminate={
                      pageIds.some((id) => selectedIds.includes(id)) &&
                      !pageIds.every((id) => selectedIds.includes(id))
                    }
                    onChange={() =>
                      onSelectionChange?.(toggleAll(pageIds, selectedIds))
                    }
                  />
                </TableHead>
              )}
              {columns.map((col) => {
                const isActive = sortKey === col.key;
                return (
                  <TableHead
                    key={col.key}
                    aria-sort={
                      col.sortable
                        ? isActive
                          ? sortDirection === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                        : undefined
                    }
                    className={cn(
                      "h-9 whitespace-nowrap",
                      col.align === "center" && "text-center",
                      col.align === "right" && "text-right",
                      col.className,
                    )}
                  >
                    {col.sortable ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="-ml-2 h-7 gap-1 px-2 text-xs font-semibold"
                        onClick={() => handleSort(col.key)}
                      >
                        {col.header}
                        {isActive ? (
                          sortDirection === "asc" ? (
                            <ArrowUpIcon className="size-3.5" />
                          ) : (
                            <ArrowDownIcon className="size-3.5" />
                          )
                        ) : (
                          <ChevronsUpDownIcon className="size-3.5 opacity-50" />
                        )}
                      </Button>
                    ) : (
                      col.header
                    )}
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {paginatedData.map((row) => {
              const rowId = (row as Record<string, unknown>)[rowKey] as string;
              return (
                <TableRow key={rowId}>
                  {selectable && (
                    <TableCell className="w-10">
                      <SelectionCheckbox
                        label={`Select order ${rowId}`}
                        checked={selectedIds.includes(rowId)}
                        onChange={() =>
                          onSelectionChange?.(
                            selectedIds.includes(rowId)
                              ? selectedIds.filter((id) => id !== rowId)
                              : [...selectedIds, rowId],
                          )
                        }
                      />
                    </TableCell>
                  )}
                  {columns.map((col) => (
                    <TableCell
                      key={col.key}
                      className={cn(
                        col.align === "center" && "text-center",
                        col.align === "right" && "text-right",
                        col.className,
                      )}
                    >
                      {col.render(row)}
                    </TableCell>
                  ))}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {showPagination && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t px-3 py-2.5">
          <p className="text-sm text-muted-foreground">
            {footerHint ??
              `Total ${sortedData.length} result${
                sortedData.length === 1 ? "" : "s"
              }`}
          </p>
          <div className="flex items-center gap-1">
            <span className="mr-2 text-xs tabular-nums text-muted-foreground">
              Page {currentPage} of {totalPages}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={currentPage === 1}
              onClick={() => setCurrentPage(1)}
              aria-label="First page"
            >
              <ChevronsLeftIcon />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={currentPage === 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
            >
              <ChevronLeftIcon />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={currentPage === totalPages}
              onClick={() =>
                setCurrentPage((p) => Math.min(totalPages, p + 1))
              }
              aria-label="Next page"
            >
              <ChevronRightIcon />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={currentPage === totalPages}
              onClick={() => setCurrentPage(totalPages)}
              aria-label="Last page"
            >
              <ChevronsRightIcon />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function toggleAll(pageIds: string[], selectedIds: string[]): string[] {
  const allSelected = pageIds.every((id) => selectedIds.includes(id));
  return allSelected
    ? selectedIds.filter((id) => !pageIds.includes(id))
    : [...new Set([...selectedIds, ...pageIds])];
}

function SelectionCheckbox({
  label,
  checked,
  indeterminate = false,
  onChange,
}: {
  label: string;
  checked: boolean;
  indeterminate?: boolean;
  onChange: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);

  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={checked}
      onChange={onChange}
      className="size-4 accent-[var(--primary)]"
    />
  );
}
