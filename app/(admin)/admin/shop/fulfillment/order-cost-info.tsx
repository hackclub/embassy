"use client";

import { ExternalLinkIcon } from "lucide-react";
import { formatCents } from "@/lib/budget";
import CopyButton from "./copy-button";
import { addressBlock, type QueueOrder } from "./order-utils";

export default function OrderCostInfo({ order }: { order: QueueOrder }) {
  const block = addressBlock(order.user);
  const hasSourcing = Boolean(order.sourcingUrl || order.sourcingNotes);

  return (
    <section className="space-y-2">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        Sourcing
      </p>
      <p className="text-sm text-muted-foreground">
        Internal cost for this buyer&apos;s region:{" "}
        <span className="font-medium text-foreground">
          {order.internalCostCents === null
            ? "not set"
            : `${formatCents(order.internalCostCents)} each`}
        </span>
      </p>
      {hasSourcing && (
        <div className="space-y-1 text-sm text-muted-foreground">
          {order.sourcingUrl && (
            <a
              href={order.sourcingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline"
            >
              Where to buy it
              <ExternalLinkIcon className="size-3" aria-hidden="true" />
            </a>
          )}
          {order.sourcingNotes && (
            <p className="whitespace-pre-wrap">{order.sourcingNotes}</p>
          )}
        </div>
      )}
      {block && (
        <div className="flex items-center gap-1.5">
          <CopyButton value={block} label="full address block" />
          <span className="text-xs text-muted-foreground">
            Copy name, address and phone as one block
          </span>
        </div>
      )}
    </section>
  );
}
