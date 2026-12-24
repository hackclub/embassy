'use client';

import { useActionState } from 'react';
import { setStandoutAction } from '@/app/actions/projectStandout';
import FormAlerts from '@/components/console/form-alerts';
import { Button } from '@/components/ui/button';

export default function StandoutButton({
  projectId,
  isStandout
}: {
  projectId: string;
  isStandout: boolean;
}) {
  const [state, formAction, pending] = useActionState(setStandoutAction, undefined);
  return (
    <form action={formAction}>
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="standout" value={String(!isStandout)} />
      <Button type="submit" size="sm" variant={isStandout ? 'secondary' : 'outline'} disabled={pending}>
        {isStandout ? 'Remove' : 'Mark as standout'}
      </Button>
      <FormAlerts error={state?.error} />
    </form>
  );
}
