"use client";

import { useActionState } from "react";
import { issuePassportAdminAction } from "@/app/actions/admin";
import Field from "@/components/console/field";
import FormAlerts from "@/components/console/form-alerts";
import SelectField from "@/components/console/select-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useKeptForm } from "@/components/console/useKeptForm";

export default function IssuePassportAdminForm({
  orgs,
}: {
  orgs: { id: string; name: string; slug: string }[];
}) {
  const [state, formAction, pending] = useActionState(
    issuePassportAdminAction,
    undefined,
  );

  const form = useKeptForm(formAction, state);

  return (
    <form {...form} className="max-w-xl space-y-5" noValidate>
      <Field label="YSWS org">
        <SelectField
          name="orgId"
          aria-label="YSWS org"
          options={orgs.map((org) => ({
            value: org.id,
            label: `${org.name} (${org.slug})`,
          }))}
          defaultValue={orgs[0]?.id}
        />
      </Field>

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
        description="If this matches a registered participant, the passport is connected to their account."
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
        <FormAlerts error={state?.error} ok={state?.ok} />
      )}

      <Button type="submit" disabled={pending}>
        {pending ? "Creating…" : "Create passport order"}
      </Button>
    </form>
  );
}
