"use client";

import { useRouter } from "next/navigation";
import { IdCardIcon, PackageIcon, WalletCardsIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { QueueName } from "@/lib/shop-queue";

const tabs = [
  { queue: "manual", label: "Manual", icon: PackageIcon },
  { queue: "grants", label: "Grants", icon: WalletCardsIcon },
  { queue: "passports", label: "Passports & IDs", icon: IdCardIcon },
] as const;

export default function QueueTabs({
  queue,
  pendingCounts,
}: {
  queue: QueueName;
  pendingCounts: Record<QueueName, number>;
}) {
  const router = useRouter();
  return (
    <Tabs
      value={queue}
      onValueChange={(next) =>
        router.push(next === "manual" ? "/admin/shop/fulfillment" : `/admin/shop/fulfillment?queue=${next}`)
      }
      className="mb-6"
    >
      <TabsList aria-label="Fulfillment queues" className="h-10!">
        {tabs.map(({ queue: value, label, icon: Icon }) => (
          <TabsTrigger key={value} value={value} className="px-3">
            <Icon aria-hidden="true" />
            {label}
            {pendingCounts[value] > 0 && (
              <Badge variant={value === queue ? "default" : "secondary"} className="tabular-nums">
                {pendingCounts[value]}
              </Badge>
            )}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
