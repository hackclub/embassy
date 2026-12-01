"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

export const rowsPerPage = 5;

export function pageSlice<Row>(rows: Row[], page: number): { rows: Row[]; page: number; pageCount: number } {
  const pageCount = Math.max(1, Math.ceil(rows.length / rowsPerPage));
  const current = Math.min(Math.max(0, page), pageCount - 1);
  return { rows: rows.slice(current * rowsPerPage, (current + 1) * rowsPerPage), page: current, pageCount };
}

export default function TablePager({
  page,
  pageCount,
  total,
  onPage,
}: {
  page: number;
  pageCount: number;
  total: number;
  onPage: (page: number) => void;
}) {
  if (total <= rowsPerPage) return null;
  const first = page * rowsPerPage + 1;
  const last = Math.min(total, first + rowsPerPage - 1);
  return (
    <div className="flex items-center justify-between gap-3 px-4 pt-4 text-sm text-muted-foreground">
      <span className="font-departure text-xs tabular-nums">
        {first}–{last} of {total}
      </span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page === 0} onClick={() => onPage(page - 1)}>
          <ChevronLeftIcon />
          Previous
        </Button>
        <Button variant="outline" size="sm" disabled={page >= pageCount - 1} onClick={() => onPage(page + 1)}>
          Next
          <ChevronRightIcon />
        </Button>
      </div>
    </div>
  );
}
