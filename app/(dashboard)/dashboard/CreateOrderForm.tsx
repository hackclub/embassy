"use client";

import { useEffect } from "react";
import { useActionState } from "react";
import { createOrderAction } from "@/app/actions/org";
import Field from "@/components/console/field";
import FormAlerts from "@/components/console/form-alerts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useKeptForm } from "@/components/console/useKeptForm";

export default function CreateOrderForm({
  orgId,
  yswsId,
  onCreated,
}: {
  orgId: string;
  yswsId?: string | null;
  onCreated?: () => void;
}) {
  const [state, formAction, pending] = useActionState(
    createOrderAction,
    undefined,
  );

  useEffect(() => {
    if (state?.ok) onCreated?.();
  }, [state, onCreated]);

  const form = useKeptForm(formAction, state);

  return (
    <form {...form} className="max-w-xl space-y-5" noValidate>
      <input type="hidden" name="orgId" value={orgId} />
      {yswsId && <input type="hidden" name="yswsId" value={yswsId} />}

      <Field label="Recipient name" htmlFor="recipientName">
        <Input
          id="recipientName"
          name="recipientName"
          type="text"
          required
          placeholder="Full name for the passport"
        />
      </Field>

      <Field
        label="Recipient email"
        htmlFor="recipientEmail"
        description="If they have an account, the passport links to it."
      >
        <Input
          id="recipientEmail"
          name="recipientEmail"
          type="email"
          required
          placeholder="participant@example.com"
        />
      </Field>

      <Field
        label="Note"
        htmlFor="note"
        optional
        description="Shipping address, event dates, anything we should know."
      >
        <Textarea id="note" name="note" rows={2} />
      </Field>

      {(state?.error || state?.ok) && (
        <FormAlerts
          error={state?.error}
          ok={
            typeof state?.ok === "string"
              ? state.ok
              : "Order created. We'll be in touch with next steps."
          }
        />
      )}

      <Button type="submit" disabled={pending}>
        {pending ? "Creating…" : "Create order"}
      </Button>
    </form>
  );
}
