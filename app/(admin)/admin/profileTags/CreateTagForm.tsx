'use client';

import { useActionState } from 'react';
import { createTagAction } from '@/app/actions/profileTags';
import Field from '@/components/console/field';
import FormAlerts from '@/components/console/form-alerts';
import SelectField from '@/components/console/select-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { accents } from '@/lib/profile/customise';
import { tagNameMaxLength } from '@/lib/profile/tags';
import { useKeptForm } from '@/components/console/useKeptForm';

export default function CreateTagForm() {
  const [state, formAction, pending] = useActionState(createTagAction, undefined);
  const form = useKeptForm(formAction, state);

  return (
    <form {...form} className="space-y-4">
      <Field label="Name" htmlFor="tagName">
        <Input id="tagName" name="name" required maxLength={tagNameMaxLength} />
      </Field>
      <Field label="Colour">
        <SelectField
          name="color"
          aria-label="Colour"
          options={accents.map((accent) => ({ value: accent, label: accent }))}
        />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? 'Creating…' : 'Create tag'}
      </Button>
      <FormAlerts error={state?.error} ok={state?.ok} />
    </form>
  );
}
