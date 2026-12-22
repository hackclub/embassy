'use client';

import { useActionState } from 'react';
import { giveBadgeAction, takeBadgeAction } from '@/app/actions/profileBadges';
import BadgeMark, { type BadgeLook } from '@/app/components/badges/BadgeMark';
import FormAlerts from '@/components/console/form-alerts';
import { Button } from '@/components/ui/button';
import { awardBadgeNames, type AwardBadgeId } from '@/lib/profile/awardBadges';
import type { FoundMaker } from '@/lib/profile/makerSearch';

export function GiveBadgeForm({
  makers,
  badges
}: {
  makers: FoundMaker[];
  badges: BadgeLook[];
}) {
  const [state, formAction, pending] = useActionState(giveBadgeAction, undefined);
  return (
    <form action={formAction} className="space-y-4">
      <fieldset className="flex flex-wrap gap-2">
        <legend className="sr-only">Badge</legend>
        {badges.map((badge) => (
          <label
            key={badge.id}
            className="has-checked:border-primary has-checked:bg-muted flex cursor-pointer flex-col items-center gap-1 rounded-md border p-2 text-xs"
          >
            <BadgeMark badge={badge} />
            <span className="flex items-center gap-1">
              <input type="radio" name="badge" value={badge.id} required />
              <span className={badge.pictureUrl ? undefined : 'sr-only'}>
                {awardBadgeNames[badge.id]}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <ul className="space-y-1">
        {makers.map((maker) => (
          <li key={maker.username}>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="username" value={maker.username} />
              <span className="font-bold">{maker.username}</span>
              {maker.slackName ? (
                <span className="text-muted-foreground">{maker.slackName}</span>
              ) : null}
            </label>
          </li>
        ))}
      </ul>
      <Button type="submit" disabled={pending}>
        Give badge
      </Button>
      <FormAlerts error={state?.error} ok={state?.ok} />
    </form>
  );
}

export function TakeBadgeButton({ badge, username }: { badge: AwardBadgeId; username: string }) {
  const [state, formAction, pending] = useActionState(takeBadgeAction, undefined);
  return (
    <form action={formAction}>
      <input type="hidden" name="badge" value={badge} />
      <input type="hidden" name="username" value={username} />
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>
        {username}
        <span aria-hidden="true">×</span>
        <span className="sr-only">: take badge back</span>
      </Button>
      <FormAlerts error={state?.error} />
    </form>
  );
}
