import Link from "next/link";
import { cn } from "@/lib/utils";
import type { QueueName } from "./queue-filter";

const tabs: { queue: QueueName; label: string; href: string }[] = [
  { queue: "normal", label: "Normal", href: "/admin/shop/fulfillment" },
  {
    queue: "passports",
    label: "Passports & IDs",
    href: "/admin/shop/fulfillment?queue=passports",
  },
];

export default function QueueTabs({
  queue,
  otherPending,
}: {
  queue: QueueName;
  otherPending: number;
}) {
  return (
    <nav aria-label="Fulfillment queues" className="mb-4 flex gap-2">
      {tabs.map((tab) => {
        const active = tab.queue === queue;
        return (
          <Link
            key={tab.queue}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm",
              active
                ? "border-foreground bg-foreground text-background"
                : "border-govuk-border text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
            {!active && otherPending > 0 && (
              <span className="rounded-full bg-muted px-1.5 text-xs text-foreground">
                {otherPending}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
