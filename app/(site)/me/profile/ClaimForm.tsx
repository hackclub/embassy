'use client';

import { useActionState, useState } from 'react';
import { claimUsernameAction, type ClaimState } from '@/app/actions/profile';
import { usernameMaxLength } from '@/lib/profile/constants';
import { slickFocusClass, slickSolidClass } from '../cardFinish';
import { useAvailability } from './useAvailability';

const initialState: ClaimState = {};

export default function ClaimForm({ currentUsername }: { currentUsername: string | null }) {
  const [state, formAction, pending] = useActionState(claimUsernameAction, initialState);
  const [value, setValue] = useState(currentUsername ?? '');
  const typed = value.trim().toLowerCase();
  const changed = typed !== '' && typed !== currentUsername;
  const availability = useAvailability(typed, changed);
  const error = availability ? (availability.free ? null : availability.message) : state.error;

  return (
    <form action={formAction} className="flex flex-col gap-1.5">
      <label htmlFor="profileUsername" className="text-sm font-medium">
        Username
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          id="profileUsername"
          name="username"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          maxLength={usernameMaxLength}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby="profileUsernameHint profileUsernameStatus"
          aria-invalid={Boolean(error)}
          className={`min-h-11 min-w-0 flex-1 rounded-[10px] border border-black/15 bg-white px-3.5 text-[0.9375rem] text-govuk-black dark:border-white/15 dark:bg-white/[0.06] dark:text-white ${slickFocusClass}`}
        />
        <button
          type="submit"
          disabled={pending || !changed || availability?.free === false}
          className={`min-h-11 rounded-[10px] px-4.5 text-sm font-medium disabled:opacity-50 ${slickSolidClass} ${slickFocusClass}`}
        >
          {pending ? 'Saving...' : currentUsername ? 'Change' : 'Claim'}
        </button>
      </div>
        <p id="profileUsernameHint" className="text-sm text-govuk-text-muted">
          Don&apos;t use your full name.
          {currentUsername ? ' You can change it once every 30 days.' : ''}
        </p>
      <p id="profileUsernameStatus" aria-live="polite" className="min-h-5 text-sm">
        {error ? (
          <span className="text-[#a12622] dark:text-red-400">{error}</span>
        ) : availability ? (
          <span className="text-[#00703c] dark:text-green-400">{availability.message}</span>
        ) : state.username === typed ? (
          'Saved.'
        ) : null}
      </p>
    </form>
  );
}
