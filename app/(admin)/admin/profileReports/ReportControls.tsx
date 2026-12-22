'use client';

import { useActionState } from 'react';
import {
  clearProfileTextAction,
  dismissReportsAction,
  removeReportedCommentAction,
  setPageHiddenAction
} from '@/app/actions/profileReports';
import FormAlerts from '@/components/console/form-alerts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function HidePageForm() {
  const [state, formAction, pending] = useActionState(setPageHiddenAction, undefined);
  return (
    <form action={formAction} className="space-y-2">
      <div className="flex gap-2">
        <Input name="username" required aria-label="Username" placeholder="username" />
        <Button type="submit" name="hide" value="true" variant="destructive" disabled={pending}>
          Hide
        </Button>
        <Button type="submit" name="hide" value="false" variant="outline" disabled={pending}>
          Unlock
        </Button>
      </div>
      <FormAlerts error={state?.error} ok={state?.ok} />
    </form>
  );
}

export function ReportButtons({
  commentId,
  deleted
}: {
  commentId: string;
  deleted: boolean;
}) {
  const [removed, removeAction, removing] = useActionState(removeReportedCommentAction, undefined);
  const [dismissed, dismissAction, dismissing] = useActionState(dismissReportsAction, undefined);
  return (
    <div className="flex flex-wrap gap-2">
      {deleted ? null : (
        <form action={removeAction}>
          <input type="hidden" name="commentId" value={commentId} />
          <Button type="submit" size="sm" variant="destructive" disabled={removing}>
            Remove comment
          </Button>
        </form>
      )}
      <form action={dismissAction}>
        <input type="hidden" name="commentId" value={commentId} />
        <Button type="submit" size="sm" variant="outline" disabled={dismissing}>
          Dismiss
        </Button>
      </form>
      <FormAlerts error={removed?.error ?? dismissed?.error} />
    </div>
  );
}

export function ClearProfileForm() {
  const [state, formAction, pending] = useActionState(clearProfileTextAction, undefined);
  return (
    <form action={formAction} className="space-y-2">
      <div className="flex gap-2">
        <Input name="username" required aria-label="Username" placeholder="username" />
        <Button type="submit" variant="outline" disabled={pending}>
          Clear
        </Button>
      </div>
      <FormAlerts error={state?.error} ok={state?.ok} />
    </form>
  );
}
