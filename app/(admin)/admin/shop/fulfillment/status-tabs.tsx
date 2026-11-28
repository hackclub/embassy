"use client";

import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { StatusTab } from "./order-utils";

const tabs: { value: StatusTab; label: string }[] = [
  { value: "PENDING", label: "Pending" },
  { value: "FULFILLED", label: "Delivered" },
  { value: "CANCELLED", label: "Cancelled" },
  { value: "ALL", label: "All" },
];

export default function StatusTabs({
  status,
  counts,
  onChange,
}: {
  status: StatusTab;
  counts: Record<StatusTab, number>;
  onChange: (next: StatusTab) => void;
}) {
  return (
    <Tabs value={status} onValueChange={(next) => onChange(next as StatusTab)}>
      <TabsList variant="line" aria-label="Order status">
        {tabs.map((tab) => (
          <TabsTrigger key={tab.value} value={tab.value} className="px-2.5">
            {tab.label}
            <Badge variant="secondary" className="tabular-nums">
              {counts[tab.value]}
            </Badge>
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
