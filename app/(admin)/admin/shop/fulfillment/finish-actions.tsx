"use client";

import { useActionState, useEffect } from "react";
import { PackageCheckIcon, SendIcon } from "lucide-react";
import {
  markShippedAction,
  sendAsGrantAction,
} from "@/app/actions/fulfillmentFinish";
import { useToast } from "@/components/console/toaster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { centsToDollarsInput } from "@/lib/shop-cost";
import type { QueueOrder } from "./order-utils";

export default function FinishActions({ order }: { order: QueueOrder }) {
  const { toast } = useToast();
  const [shipState, shipAction, shipPending] = useActionState(
    markShippedAction,
    undefined,
  );
  const [grantState, grantAction, grantPending] = useActionState(
    sendAsGrantAction,
    undefined,
  );

  useEffect(() => {
    if (shipState?.ok)
      toast({ title: shipState.ok, description: shipState.warning });
  }, [shipState, toast]);
  useEffect(() => {
    if (grantState?.ok) toast({ title: grantState.ok });
  }, [grantState, toast]);

  if (order.fulfillmentMethod === "GRANT") {
    return (
      <p className="text-sm text-muted-foreground">
        Queued as a grant for ${centsToDollarsInput(order.fallbackGrantCents)}
        {order.fallbackGrantReason ? ` (${order.fallbackGrantReason})` : ""}. It
        is in the next grant export.
      </p>
    );
  }

  const suggested =
    order.internalCostCents === null
      ? null
      : order.internalCostCents * order.quantity;

  return (
    <div className="flex flex-col gap-4">
      <form action={shipAction} className="space-y-2">
        <input type="hidden" name="orderId" value={order.id} />
        <Label htmlFor={`ship-cost-${order.id}`}>Actual cost paid (USD)</Label>
        <Input
          id={`ship-cost-${order.id}`}
          name="actualCostDollars"
          inputMode="decimal"
          placeholder="4.50"
          required
        />
        <Input
          name="fulfillmentNote"
          maxLength={500}
          placeholder="Tracking link or note (optional)"
        />
        {shipState?.error && (
          <p className="text-xs text-status-error-fg">{shipState.error}</p>
        )}
        {shipState?.warning && (
          <p className="text-xs text-status-warning-fg">{shipState.warning}</p>
        )}
        <Button type="submit" disabled={shipPending}>
          <PackageCheckIcon aria-hidden="true" />
          {shipPending ? "Saving…" : "Mark shipped"}
        </Button>
      </form>

      <form
        action={grantAction}
        className="space-y-2 border-t border-govuk-border pt-4"
      >
        <input type="hidden" name="orderId" value={order.id} />
        <Label htmlFor={`grant-amount-${order.id}`}>
          Send as grant instead (total, USD)
        </Label>
        <Input
          id={`grant-amount-${order.id}`}
          name="grantDollars"
          inputMode="decimal"
          defaultValue={centsToDollarsInput(suggested)}
          required
        />
        <Input
          name="grantReason"
          maxLength={200}
          placeholder="Why we can't ship it"
          required
        />
        {grantState?.error && (
          <p className="text-xs text-status-error-fg">{grantState.error}</p>
        )}
        <Button type="submit" variant="outline" disabled={grantPending}>
          <SendIcon aria-hidden="true" />
          {grantPending ? "Saving…" : "Send as grant"}
        </Button>
      </form>
    </div>
  );
}
