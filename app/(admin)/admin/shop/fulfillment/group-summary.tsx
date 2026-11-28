"use client";

import { useMemo } from "react";
import { MetaTag } from "@/components/console/status-pill";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { QueueOrder } from "./order-utils";

export default function GroupSummary({ orders }: { orders: QueueOrder[] }) {
  const groups = useMemo(() => {
    const byItem = new Map<
      string,
      { name: string; units: number; orders: number; category: string | null }
    >();
    for (const order of orders) {
      const existing = byItem.get(order.item.id);
      if (existing) {
        existing.units += order.quantity;
        existing.orders += 1;
      } else {
        byItem.set(order.item.id, {
          name: order.item.name,
          units: order.quantity,
          orders: 1,
          category: order.item.category,
        });
      }
    }
    return [...byItem.values()].sort((first, second) => second.units - first.units);
  }, [orders]);

  if (groups.length === 0) return null;
  const totalUnits = groups.reduce((sum, group) => sum + group.units, 0);

  return (
    <Card size="sm" className="mt-4">
      <CardHeader>
        <CardTitle className="text-sm">
          Pick and pack · {totalUnits} item{totalUnits === 1 ? "" : "s"} across {groups.length}{" "}
          prize{groups.length === 1 ? "" : "s"}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-wrap gap-2">
          {groups.map((group) => (
            <li
              key={group.name}
              className="flex items-center gap-2 rounded-md border border-border px-2 py-1"
            >
              <span className="text-sm">{group.name}</span>
              {group.category && <MetaTag>{group.category}</MetaTag>}
              <span className="text-sm font-medium tabular-nums">× {group.units}</span>
              <span className="text-xs text-muted-foreground">
                {group.orders} order{group.orders === 1 ? "" : "s"}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
