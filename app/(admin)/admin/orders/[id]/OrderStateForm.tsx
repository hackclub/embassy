"use client";

import { useState } from "react";
import { useActionState } from "react";
import {
  updateOrderStateAction,
  type OrderFormState,
} from "./actions";
import Field from "@/components/console/field";
import FormAlerts from "@/components/console/form-alerts";
import SelectField from "@/components/console/select-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const STATE_OPTIONS: { value: string; label: string; description: string }[] = [
  { value: "AWAITING_RECIPIENT_DETAILS", label: "Awaiting details", description: "Waiting for the recipient to submit their details." },
  { value: "RECIPIENT_DETAILS_RECEIVED", label: "Details received", description: "Recipient details have been received." },
  { value: "DRAFTING", label: "Drafting", description: "The passport is being drafted." },
  { value: "DRAFT_READY", label: "Draft ready", description: "The draft is ready for review." },
  { value: "SENT_TO_HQ", label: "Sent to HQ", description: "Sent to Hack Club HQ for printing." },
  { value: "RECEIVED_FROM_HQ", label: "Received from HQ", description: "HQ has received the passport." },
  { value: "SHIPPING", label: "Shipping", description: "The passport is on its way to the recipient." },
  { value: "DELIVERED", label: "Delivered", description: "The passport has been delivered." },
  { value: "CANCELLED", label: "Cancelled", description: "The order has been cancelled." },
  { value: "ERROR", label: "Error", description: "Something went wrong with this order." },
];

export const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "PENDING", label: "Pending" },
  { value: "CONFIRMED", label: "Confirmed" },
  { value: "SHIPPED", label: "Shipped" },
];

export default function OrderStateForm({
  orderId,
  currentState,
  status,
  allowCancel = false,
}: {
  orderId: string;
  currentState: string;
  status: string;
  allowCancel?: boolean;
}) {
  const [state, formAction, pending] = useActionState<
    OrderFormState,
    FormData
  >(updateOrderStateAction, undefined);
  // Derived, not seeded: the server sends a new currentState after an update, and
  // a seeded useState would keep re-submitting the old one.
  const [stateOverride, setStateOverride] = useState<string | null>(null);
  const selectedState = stateOverride ?? currentState;

  return (
    <form action={formAction} className="max-w-xl space-y-5" noValidate>
      <input type="hidden" name="orderId" value={orderId} />

      <Field
        label="State"
        description={STATE_OPTIONS.find((s) => s.value === selectedState)?.description}
      >
        <SelectField
          name="currentState"
          options={STATE_OPTIONS.filter(
            (o) => allowCancel || (o.value !== "CANCELLED" && o.value !== "ERROR"),
          ).map(({ value, label }) => ({ value, label }))}
          defaultValue={currentState}
          onChange={setStateOverride}
        />
      </Field>

      <Field label="Fulfillment status">
        <SelectField
          name="status"
          options={STATUS_OPTIONS}
          defaultValue={status}
        />
      </Field>

      <Field
        label="Reason"
        htmlFor="reason"
        optional
        description="Recorded in the order activity feed."
      >
        <Input
          id="reason"
          name="reason"
          type="text"
          maxLength={300}
          placeholder="Why is the state changing?"
        />
      </Field>

      {(state?.error || state?.ok) && <FormAlerts error={state?.error} ok={state?.ok} />}

      <Button type="submit" disabled={pending}>
        {pending ? "Updating…" : "Update state"}
      </Button>
    </form>
  );
}
