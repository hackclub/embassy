"use client";

import { useActionState } from "react";
import { updateOrderDetailsAction, type OrderFormState } from "./actions";
import Field from "@/components/console/field";
import FormAlerts from "@/components/console/form-alerts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export default function OrderEditForm({
  orderId,
  recipientName,
  recipientEmail,
  note,
}: {
  orderId: string;
  recipientName: string;
  recipientEmail: string;
  note: string;
}) {
  const [state, formAction, pending] = useActionState<
    OrderFormState,
    FormData
  >(updateOrderDetailsAction, undefined);

  return (
    <form action={formAction} className="max-w-xl space-y-5" noValidate>
      <input type="hidden" name="orderId" value={orderId} />

      <Field label="Recipient name" htmlFor="recipientName">
        <Input
          id="recipientName"
          name="recipientName"
          type="text"
          required
          defaultValue={recipientName}
        />
      </Field>

      <Field
        label="Recipient email"
        htmlFor="recipientEmail"
        description="If this matches a registered participant, the order is linked to their account. The tracking link stays the same."
      >
        <Input
          id="recipientEmail"
          name="recipientEmail"
          type="email"
          required
          defaultValue={recipientEmail}
        />
      </Field>

      <Field
        label="Note"
        htmlFor="note"
        optional
        description="Shipping address, event dates, anything we should know."
      >
        <Textarea id="note" name="note" rows={3} defaultValue={note} />
      </Field>

      {(state?.error || state?.ok) && <FormAlerts error={state?.error} ok={state?.ok} />}

      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save changes"}
      </Button>
    </form>
  );
}
