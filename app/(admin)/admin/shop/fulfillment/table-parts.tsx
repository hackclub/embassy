"use client";

import { useRef } from "react";
import { ArrowDownIcon, ArrowUpIcon, ChevronsUpDownIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TableHead } from "@/components/ui/table";
import { cn } from "@/lib/utils";

type SortDirection = "asc" | "desc";

export function SortableHead({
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
