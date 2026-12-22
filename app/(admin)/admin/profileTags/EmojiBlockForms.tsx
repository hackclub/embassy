'use client';

import { useActionState } from 'react';
import { blockEmojiAction, unblockEmojiAction } from '@/app/actions/profileEmojiBlock';
import FormAlerts from '@/components/console/form-alerts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function BlockEmojiForm() {
  const [state, formAction, pending] = useActionState(blockEmojiAction, undefined);
  return (
    <form action={formAction} className="space-y-2">
      <div className="flex gap-2">
        <Input name="name" aria-label="Emoji name" placeholder="emoji name" required />
        <Button type="submit" disabled={pending}>
          Block
        </Button>
      </div>
      <FormAlerts error={state?.error} ok={state?.ok} />
    </form>
  );
}

export function UnblockEmojiButton({ name }: { name: string }) {
  const [state, formAction, pending] = useActionState(unblockEmojiAction, undefined);
  return (
    <form action={formAction}>
      <input type="hidden" name="name" value={name} />
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>
        :{name}:<span aria-hidden="true">×</span>
        <span className="sr-only">: unblock</span>
      </Button>
      <FormAlerts error={state?.error} />
    </form>
  );
}
