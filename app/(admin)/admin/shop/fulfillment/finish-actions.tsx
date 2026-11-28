"use client";

import { useActionState, useEffect } from "react";
import { PackageCheckIcon, SendIcon, Undo2Icon, WalletCardsIcon } from "lucide-react";
import {
  markShippedAction,
  moveGrantToManualAction,
  sendAsGrantAction,
} from "@/app/actions/fulfillmentFinish";
import { useToast } from "@/components/console/toaster";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { centsToDollarsInput } from "@/lib/shop-cost";
import { defaultGrantCents, grantCapCents } from "@/lib/shop-fulfillment-input";
import type { QueueOrder } from "./order-utils";

function QueuedGrant({ order }: { order: QueueOrder }) {
  const { toast } = useToast();
  const [state, action, pending] = useActionState(moveGrantToManualAction, undefined);
  useEffect(() => {
    if (state?.ok) toast({ title: state.ok });
  }, [state, toast]);

  return (
    <div className="flex flex-col gap-3">
      <Alert>
        <WalletCardsIcon aria-hidden="true" />
        <AlertTitle>In the grant queue for ${centsToDollarsInput(order.fallbackGrantCents)}</AlertTitle>
        <AlertDescription>
          {order.fallbackGrantReason ?? "Sent as a grant instead."} It goes out in the next card
          grant export.
        </AlertDescription>
      </Alert>
      <form action={action}>
        <input type="hidden" name="orderId" value={order.id} />
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          <Undo2Icon aria-hidden="true" />
          {pending ? "Moving…" : "Move back to manual"}
        </Button>
      </form>
      {state?.error && <p className="text-xs text-status-error-fg">{state.error}</p>}
    </div>
  );
}

export default function FinishActions({ order }: { order: QueueOrder }) {
  const { toast } = useToast();
  const [shipState, shipAction, shipPending] = useActionState(markShippedAction, undefined);
  const [grantState, grantAction, grantPending] = useActionState(sendAsGrantAction, undefined);

  useEffect(() => {
    if (shipState?.ok) toast({ title: shipState.ok, description: shipState.warning });
  }, [shipState, toast]);
  useEffect(() => {
    if (grantState?.ok) toast({ title: grantState.ok });
  }, [grantState, toast]);

  if (order.fulfillmentMethod === "GRANT") return <QueuedGrant order={order} />;

  if (order.itemGrantCents !== null) {
    return (
      <Alert>
        <WalletCardsIcon aria-hidden="true" />
        <AlertTitle>Grant prize</AlertTitle>
        <AlertDescription>
          ${centsToDollarsInput(order.itemGrantCents * order.quantity)} goes out in the next card
          grant export.
        </AlertDescription>
      </Alert>
    );
  }

  const capCents = grantCapCents(order.creditsSpent);
  const suggested = defaultGrantCents(order.internalCostCents, order.quantity, order.creditsSpent);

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
        <Input name="fulfillmentNote" maxLength={500} placeholder="Tracking link or note (optional)" />
        {shipState?.error && <p className="text-xs text-status-error-fg">{shipState.error}</p>}
        {shipState?.warning && <p className="text-xs text-status-warning-fg">{shipState.warning}</p>}
        <Button type="submit" disabled={shipPending}>
          <PackageCheckIcon aria-hidden="true" />
          {shipPending ? "Saving…" : "Mark shipped"}
        </Button>
      </form>

      <Separator />

      <form action={grantAction} className="space-y-2">
        <input type="hidden" name="orderId" value={order.id} />
        <Label htmlFor={`grant-amount-${order.id}`}>Can&apos;t find it? Send as a grant (USD)</Label>
        <Input
          id={`grant-amount-${order.id}`}
          name="grantDollars"
          inputMode="decimal"
          defaultValue={centsToDollarsInput(suggested)}
          required
        />
        <p className="text-xs text-muted-foreground">
          Up to ${centsToDollarsInput(capCents)}, which is 45¢ per stamp spent. It moves to the grant
          queue.
        </p>
        <Input name="grantReason" maxLength={200} placeholder="Why we can't ship it" required />
        {grantState?.error && <p className="text-xs text-status-error-fg">{grantState.error}</p>}
        <Button type="submit" variant="outline" disabled={grantPending}>
          <SendIcon aria-hidden="true" />
          {grantPending ? "Saving…" : "Send as grant"}
        </Button>
      </form>
    </div>
  );
}
