"use client";

import { useActionState } from "react";
import { addOrganizerAction } from "@/app/actions/admin";
import Field from "@/components/console/field";
import FormAlerts from "@/components/console/form-alerts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useKeptForm } from "@/components/console/useKeptForm";

export default function AddOrganizerForm() {
  const [state, formAction, pending] = useActionState(
    addOrganizerAction,
    undefined,
  );

  const form = useKeptForm(formAction, state);

  return (
    <form {...form} className="max-w-xl space-y-5" noValidate>
      <Field label="Their email" htmlFor="email">
        <Input id="email" name="email" type="email" required />
      </Field>

      <Field label="YSWS name" htmlFor="orgName">
        <Input id="orgName" name="orgName" type="text" required />
      </Field>

      <Field
        label="Slug"
        htmlFor="orgSlug"
        description="Lowercase letters, numbers and dashes."
      >
        <Input
          id="orgSlug"
          name="orgSlug"
          type="text"
          required
          pattern="[a-z0-9-]+"
        />
      </Field>

      {(state?.error || state?.ok) && (
        <FormAlerts error={state?.error} ok={state?.ok} />
      )}

      <Button type="submit" disabled={pending}>
        {pending ? "Registering…" : "Register organizer"}
      </Button>
    </form>
  );
}
