"use client";

import { useCallback } from "react";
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
import { Badge } from "@/components/ui/badge";

const ALL = "__all__";

type FilterOption = { value: string; label: string };

type FilterConfig = {
  key: string;
  label: string;
  type: "search" | "select";
  options?: FilterOption[];
  placeholder?: string;
};

interface FilterBarProps {
  filters: FilterConfig[];
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
  onClear: () => void;
  hasActiveFilters: boolean;
  className?: string;
}

export default function FilterBar({
  filters,
  values,
  onChange,
  onClear,
  hasActiveFilters,
  className = "",
}: FilterBarProps) {
  const handleChange = useCallback(
    (key: string, value: string) => {
      onChange({ ...values, [key]: value });
    },
    [values, onChange],
  );

  return (
    <div className={`mb-4 space-y-3 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        {filters.map((filter) => {
          if (filter.type === "search") {
            return (
              <div key={filter.key} className="relative min-w-52 flex-1 sm:max-w-72">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id={`filter-${filter.key}`}
                  type="search"
                  value={values[filter.key] ?? ""}
                  onChange={(e) => handleChange(filter.key, e.target.value)}
                  placeholder={
                    filter.placeholder ?? `Search ${filter.label.toLowerCase()}`
                  }
                  className="pr-8 pl-8"
                />
                {values[filter.key] && (
                  <button
                    type="button"
                    onClick={() => handleChange(filter.key, "")}
                    className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    aria-label={`Clear ${filter.label}`}
                  >
                    <XIcon className="size-4" />
                  </button>
                )}
              </div>
            );
          }

          const items: Record<string, React.ReactNode> = {
            [ALL]: filter.placeholder ?? `All ${filter.label.toLowerCase()}`,
            ...(filter.options ?? []).reduce<Record<string, React.ReactNode>>(
              (acc, opt) => {
                acc[opt.value] = opt.label;
                return acc;
              },
              {},
            ),
          };

          return (
            <Select
              key={filter.key}
              items={items}
              value={values[filter.key] || ALL}
              onValueChange={(value) =>
                handleChange(filter.key, value === ALL || !value ? "" : value)
              }
            >
              <SelectTrigger
                id={`filter-${filter.key}`}
                className="w-auto min-w-40"
                size="default"
                aria-label={filter.label}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(items).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          );
        })}

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onClear}
          disabled={!hasActiveFilters}
        >
          Clear
        </Button>
      </div>

      {hasActiveFilters && (
        <div
          className="flex flex-wrap items-center gap-2"
          role="status"
          aria-live="polite"
        >
          {Object.entries(values)
            .filter(([, v]) => v)
            .map(([key, value]) => {
              const filter = filters.find((f) => f.key === key);
              const label =
                filter?.type === "select"
                  ? (filter.options?.find((o) => o.value === value)?.label ??
                    value)
                  : value;
              return (
                <Badge key={key} variant="secondary" className="gap-1 font-normal">
                  <span className="text-muted-foreground">
                    {filter?.label ?? key}:
                  </span>
                  <span className="max-w-40 truncate font-medium">{label}</span>
                  <button
                    type="button"
                    onClick={() => handleChange(key, "")}
                    className="ml-0.5 text-muted-foreground hover:text-foreground"
                    aria-label={`Remove ${filter?.label ?? key} filter`}
                  >
                    <XIcon className="size-3" />
                  </button>
                </Badge>
              );
            })}
        </div>
      )}
    </div>
  );
}
