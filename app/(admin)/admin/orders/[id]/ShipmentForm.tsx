"use client";

import { useActionState } from "react";
import { PlusIcon } from "lucide-react";
import { createShipmentAction } from "./actions";
import FormAlerts from "@/components/console/form-alerts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useKeptForm } from "@/components/console/useKeptForm";

export default function ShipmentForm({ orderId }: { orderId: string }) {
  const [state, formAction, pending] = useActionState(
    createShipmentAction,
    undefined,
  );

  const form = useKeptForm(formAction, state);

  return (
    <form
      {...form}
      className="rounded-lg border-govuk-border border border-dashed bg-muted/30 p-4"
    >
      <p className="mb-3 text-sm font-medium">Add shipment</p>
      <input type="hidden" name="orderId" value={orderId} />
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="carrier" className="text-xs">
            Carrier
          </Label>
          <Input id="carrier" name="carrier" type="text" required placeholder="USPS" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="trackingNumber" className="text-xs">
            Tracking number
          </Label>
          <Input
            id="trackingNumber"
            name="trackingNumber"
            type="text"
            required
            placeholder="9400 1000 …"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="shipment-note" className="text-xs">
            Note (optional)
          </Label>
          <Input
            id="shipment-note"
            name="note"
            type="text"
            maxLength={300}
          />
        </div>
      </div>
      {(state?.error || state?.ok) && (
        <div className="mt-3">
          <FormAlerts error={state?.error} ok={state?.ok} />
        </div>
      )}
      <div className="mt-3">
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          <PlusIcon />
          {pending ? "Adding…" : "Add shipment"}
        </Button>
      </div>
    </form>
  );
}
