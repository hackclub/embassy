'use client';

import { useActionState } from 'react';
import { rerollFunTagAction, type CustomiseState } from '@/app/actions/profileCustomise';
import { slickFocusClass, slickPillClass } from '../cardFinish';

const initialState: CustomiseState = {};

export default function FunTagReroll({
  funTag,
  canReroll
}: {
  funTag: string;
  canReroll: boolean;
}) {
  const [state, formAction, pending] = useActionState(rerollFunTagAction, initialState);
  return (
    <form action={formAction} className="mt-3 flex flex-wrap items-center gap-3 text-sm">
      <span>
        Your tag: <strong>{funTag}</strong>
      </span>
      <button
        type="submit"
        disabled={pending || !canReroll}
        className={`${slickPillClass} min-h-11 disabled:opacity-50 ${slickFocusClass}`}
      >
        {canReroll ? 'Reroll' : 'Rerolled, try tomorrow'}
      </button>
      <span aria-live="polite">{state.error ?? state.ok}</span>
    </form>
  );
}
