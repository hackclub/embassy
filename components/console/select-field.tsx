"use client";

import { useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export default function SelectField({
  name,
  options,
  defaultValue,
  onChange,
  className = "",
  "aria-label": ariaLabel,
}: {
  name: string;
  options: { value: string; label: string }[];
  defaultValue?: string;
  onChange?: (value: string) => void;
  className?: string;
  "aria-label"?: string;
}) {
  // Derived, not seeded: `useState(defaultValue)` only reads the prop on the
  // first render, so after a save + revalidation the field kept re-submitting a
  // stale value. An explicit user choice still wins until the default changes.
  const [override, setOverride] = useState<string | null>(null);
  const value = override ?? defaultValue ?? options[0]?.value ?? "";

  const items = options.reduce<Record<string, React.ReactNode>>((acc, opt) => {
    acc[opt.value] = opt.label;
    return acc;
  }, {});

  return (
    <div className={className}>
      <Select
        items={items}
        value={value}
        onValueChange={(next) => {
          if (next === null) return;
          setOverride(next);
          onChange?.(next);
        }}
      >
        <SelectTrigger aria-label={ariaLabel ?? name} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <input type="hidden" name={name} value={value} />
    </div>
  );
}
