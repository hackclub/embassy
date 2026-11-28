"use client";

import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const pageSizes = [25, 50, 100];

export default function QueuePagination({
  page,
  totalPages,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  totalPages: number;
  pageSize: number;
  onPageChange: (next: number) => void;
  onPageSizeChange: (next: number) => void;
}) {
  const steps = [
    { label: "First page", icon: ChevronsLeftIcon, target: 1, disabled: page === 1 },
    { label: "Previous page", icon: ChevronLeftIcon, target: page - 1, disabled: page === 1 },
    { label: "Next page", icon: ChevronRightIcon, target: page + 1, disabled: page === totalPages },
    { label: "Last page", icon: ChevronsRightIcon, target: totalPages, disabled: page === totalPages },
  ];
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <label htmlFor="queue-page-size">Rows</label>
        <Select
          items={pageSizes.map((size) => ({ value: String(size), label: String(size) }))}
          value={String(pageSize)}
          onValueChange={(value) => onPageSizeChange(Number(value))}
        >
          <SelectTrigger id="queue-page-size" size="sm" className="w-auto" aria-label="Rows per page">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {pageSizes.map((size) => (
              <SelectItem key={size} value={String(size)}>
                {size}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center gap-1">
        <span className="mr-2 text-xs tabular-nums text-muted-foreground">
          Page {page} of {totalPages}
        </span>
        {steps.map(({ label, icon: Icon, target, disabled }) => (
          <Button
            key={label}
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={disabled}
            onClick={() => onPageChange(target)}
            aria-label={label}
          >
            <Icon aria-hidden="true" />
          </Button>
        ))}
      </div>
    </div>
  );
}
