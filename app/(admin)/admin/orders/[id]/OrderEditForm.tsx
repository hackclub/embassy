"use client";

import { useActionState } from "react";
import { updateOrderDetailsAction, type OrderFormState } from "./actions";
import Field from "@/components/console/field";
import FormAlerts from "@/components/console/form-alerts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useKeptForm } from "@/components/console/useKeptForm";

export default function OrderEditForm({
  orderId,
  canViewName,
  recipientName,
  recipientEmail,
  note,
}: {
  orderId: string;
  canViewName: boolean;
  recipientName: string;
  recipientEmail: string;
  note: string;
}) {
  const [state, formAction, pending] = useActionState<
    OrderFormState,
    FormData
  >(updateOrderDetailsAction, undefined);

  const form = useKeptForm(formAction);

  return (
    <form {...form} className="max-w-xl space-y-5" noValidate>
      <input type="hidden" name="orderId" value={orderId} />

      <Field
        label="Recipient name"
        htmlFor="recipientName"
        description={
          canViewName
            ? undefined
            : "Withheld. A recipient's legal name can only be viewed and changed by a superadmin. Saving will leave it unchanged."
        }
      >
        <Input
          id="recipientName"
          name={canViewName ? "recipientName" : undefined}
          type="text"
          required={canViewName}
          disabled={!canViewName}
          readOnly={!canViewName}
          placeholder={canViewName ? undefined : "withheld"}
          defaultValue={canViewName ? recipientName : ""}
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
