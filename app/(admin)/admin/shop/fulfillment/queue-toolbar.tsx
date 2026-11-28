"use client";

import { SearchIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const allItems = "__all__";

export default function QueueToolbar({
  searchDraft,
  onSearchDraftChange,
  onSearchCommit,
  items,
  itemFilter,
  onItemFilterChange,
  onClear,
  hasActiveFilters,
  shownCount,
  totalCount,
}: {
  searchDraft: string;
  onSearchDraftChange: (value: string) => void;
  onSearchCommit: (value: string) => void;
  items: { value: string; label: string }[];
  itemFilter: string;
  onItemFilterChange: (value: string | null) => void;
  onClear: () => void;
  hasActiveFilters: boolean;
  shownCount: number;
  totalCount: number;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-52 flex-1 sm:max-w-72">
        <SearchIcon
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <label htmlFor="queue-search" className="sr-only">
          Search orders by buyer, email, item or order ID
        </label>
        <Input
          id="queue-search"
          type="search"
          value={searchDraft}
          onChange={(event) => onSearchDraftChange(event.target.value)}
          onBlur={() => onSearchCommit(searchDraft.trim())}
          onKeyDown={(event) => {
            if (event.key === "Enter") onSearchCommit(searchDraft.trim());
          }}
          placeholder="Buyer, email, item, order ID"
          className="pr-8 pl-8"
        />
        {searchDraft && (
          <button
            type="button"
            onClick={() => {
              onSearchDraftChange("");
              onSearchCommit("");
            }}
            className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            aria-label="Clear search"
          >
            <XIcon className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <Select
        items={[{ value: allItems, label: "All items" }, ...items]}
        value={itemFilter || allItems}
        onValueChange={(value) => onItemFilterChange(value === allItems ? null : value)}
      >
        <SelectTrigger className="w-auto min-w-40" aria-label="Filter by item">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={allItems}>All items</SelectItem>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Button type="button" variant="outline" size="sm" onClick={onClear} disabled={!hasActiveFilters}>
        Clear
      </Button>

      <span className="ml-auto text-xs text-muted-foreground">
        {shownCount} of {totalCount} orders
      </span>
    </div>
  );
}
