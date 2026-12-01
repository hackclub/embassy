"use client";

import { useMemo, useState } from "react";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { cn } from "cn";
import {
  ALL_SEGMENT,
  SEGMENT_LABELS,
  SEGMENTS,
} from "@/lib/slack-campaigns";

export type SegmentCount = { segment: string; count: number };

export default function SegmentPicker({
  options,
  selected,
  onChange,
}: {
  options: SegmentCount[];
  selected: string[];
  onChange: (segments: string[]) => void;
}) {
  const [open, setOpen] = useState(false);

  const countBy = useMemo(
    () => new Map(options.map((option) => [option.segment, option.count])),
    [options],
  );
  const everyoneSelected =
    selected.includes(ALL_SEGMENT) || selected.length === SEGMENTS.length;
  const selectedCount = everyoneSelected
    ? (countBy.get(ALL_SEGMENT) ?? 0)
    : selected.reduce((sum, segment) => sum + (countBy.get(segment) ?? 0), 0);

  function toggle(segment: string) {
    const base = everyoneSelected ? [...SEGMENTS] : selected;
    const next = base.includes(segment)
      ? base.filter((value) => value !== segment)
      : [...base, segment];
    onChange(next.length === SEGMENTS.length ? [ALL_SEGMENT] : next);
  }

  function label(): string {
    if (everyoneSelected) return "Everyone";
    if (selected.length === 0) return "No audience";
    const labels = selected.map((segment) => SEGMENT_LABELS[segment] ?? segment);
    return labels.length <= 2 ? labels.join(" & ") : `${labels.length} audiences`;
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className={cn(
          "flex h-10 w-full items-center justify-between gap-2 rounded-lg border px-3 text-left text-sm transition-colors",
          open ? "border-primary bg-primary/5" : "hover:bg-muted",
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium">{label()}</span>
          <span className="font-hc text-lg">
            {selectedCount.toLocaleString()}
          </span>
        </span>
        <ChevronDownIcon
          className={cn("size-4 shrink-0", open && "rotate-180")}
        />
      </button>
      {open && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div className="absolute left-0 right-0 z-50 mt-1 rounded-lg border bg-popover p-2 shadow-md">
            <button
              type="button"
              onClick={() => onChange(everyoneSelected ? [] : [ALL_SEGMENT])}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
            >
              <span
                className={cn(
                  "flex size-4 shrink-0 items-center justify-center rounded border bg-transparent",
                  everyoneSelected &&
                    "border-primary bg-primary text-primary-foreground",
                )}
              >
                {everyoneSelected && <CheckIcon className="size-3" />}
              </span>
              <span className="font-medium">Everyone</span>
              <span className="ml-auto font-hc text-base">
                {(countBy.get(ALL_SEGMENT) ?? 0).toLocaleString()}
              </span>
            </button>
            <div className="my-1 border-t" />
            {SEGMENTS.map((segment) => {
              const checked =
                everyoneSelected || selected.includes(segment);
              return (
                <button
                  key={segment}
                  type="button"
                  onClick={() => toggle(segment)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
                >
                  <span
                    className={cn(
                      "flex size-4 shrink-0 items-center justify-center rounded border bg-transparent",
                      checked &&
                        "border-primary bg-primary text-primary-foreground",
                    )}
                  >
                    {checked && <CheckIcon className="size-3" />}
                  </span>
                  <span className="font-medium">
                    {SEGMENT_LABELS[segment] ?? segment}
                  </span>
                  <span className="ml-auto font-hc text-base">
                    {(countBy.get(segment) ?? 0).toLocaleString()}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
