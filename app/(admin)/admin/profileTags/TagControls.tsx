'use client';

import { useActionState } from 'react';
import { giveTagAction, takeTagAction } from '@/app/actions/profileTags';
import FormAlerts from '@/components/console/form-alerts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function GiveTagForm({ tagId }: { tagId: string }) {
  const [state, formAction, pending] = useActionState(giveTagAction, undefined);
  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="tagId" value={tagId} />
      <div className="flex gap-2">
        <Input name="username" required aria-label="Username" placeholder="username" />
        <Button type="submit" variant="outline" disabled={pending}>
          Give
        </Button>
      </div>
      <FormAlerts error={state?.error} ok={state?.ok} />
    </form>
  );
}

export function TakeTagButton({ tagId, username }: { tagId: string; username: string }) {
  const [state, formAction, pending] = useActionState(takeTagAction, undefined);
  return (
    <form action={formAction}>
      <input type="hidden" name="tagId" value={tagId} />
      <input type="hidden" name="username" value={username} />
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>
        {username}
        <span aria-hidden="true">×</span>
        <span className="sr-only">: take tag back</span>
      </Button>
      <FormAlerts error={state?.error} />
    </form>
  );
}
