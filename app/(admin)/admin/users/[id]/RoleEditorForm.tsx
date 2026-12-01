"use client";

import { useActionState } from "react";
import { setRoleAction, type AdminFormState } from "@/app/actions/admin";
import Field from "@/components/console/field";
import FormAlerts from "@/components/console/form-alerts";
import SelectField from "@/components/console/select-field";
import { Button } from "@/components/ui/button";
import { ROLE_LABEL } from "@/lib/roles";

export default function RoleEditorForm({
  email,
  currentRole,
  isSelf = false,
  envEscalated = false,
}: {
  email: string;
  currentRole: string;
  isSelf?: boolean;
  envEscalated?: boolean;
}) {
  const [state, formAction, pending] = useActionState<
    AdminFormState,
    FormData
  >(setRoleAction, undefined);

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="email" value={email} />
      <Field label="New role" description="Changes take effect immediately.">
        <SelectField
          name="role"
          aria-label="New role"
          options={(
            ["PARTICIPANT", "ORGANIZER", "ADMIN", "SUPERADMIN"] as const
          ).map((value) => ({ value, label: ROLE_LABEL[value] }))}
          defaultValue={currentRole}
        />
      </Field>
      {(isSelf || envEscalated) && (
        <p className="text-xs text-muted-foreground">
          {envEscalated
            ? "This email is a superadmin via SUPERADMIN_EMAILS, so it stays an admin even if set to Participant here. Set it to Organizer or Admin to persist a lower role."
            : isSelf
              ? "You're editing your own account."
              : null}
        </p>
      )}
      {(state?.error || state?.ok) && (
        <FormAlerts error={state?.error} ok={state?.ok} />
      )}
      <Button type="submit" size="sm" disabled={pending} className="w-full">
        {pending ? "Saving…" : "Set role"}
      </Button>
    </form>
  );
}
