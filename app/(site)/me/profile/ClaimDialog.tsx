'use client';

import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { claimUsernameAction, type ClaimState } from '@/app/actions/profile';
import { actionErrorMessage } from '@/lib/actionError';
import { usernameMaxLength } from '@/lib/profile/constants';
import pixel from '@/app/components/pixel/pixel.module.css';
import { slickFocusClass } from '../cardFinish';
import styles from './claimDialog.module.css';
import { slackNameFact } from './publicFacts';
import { useAvailability } from './useAvailability';

const buttonClass = `${pixel.stepSmall} ${styles.button} min-h-12 w-full px-4 text-sm font-medium disabled:opacity-50`;

async function claim(previous: ClaimState, data: FormData): Promise<ClaimState> {
  try {
    return await claimUsernameAction(previous, data);
  } catch (error) {
    return { error: actionErrorMessage(error), canSkip: true };
  }
}

export default function ClaimDialog() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, formAction, pending] = useActionState(claim, {});
  const [value, setValue] = useState('');
  const [skipped, setSkipped] = useState(false);
  const typed = value.trim().toLowerCase();
  const availability = useAvailability(typed, typed !== '');
  const error = availability ? (availability.free ? null : availability.message) : state.error;

  // opened from script, so without javascript there is no dialog to get stuck behind
  useEffect(() => {
    if (!skipped) dialogRef.current?.showModal();
  }, [skipped]);

  if (skipped) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="claimTitle"
      aria-describedby="claimFacts"
      className={`${pixel.step} ${styles.dialog} font-polysans`}
      onCancel={(event) => event.preventDefault()}
      // browsers let a second escape through cancel
      onClose={() => dialogRef.current?.showModal()}
      // other key handlers on the page, like the tour's focus trap, must not act on these
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.preventDefault();
        event.stopPropagation();
      }}
      onKeyUp={(event) => event.stopPropagation()}
    >
      <div className={`${pixel.step} ${styles.panel} p-4 sm:p-6`}>
        <h2 id="claimTitle" className="font-pixel-hackers text-3xl leading-none">
          pick your name
        </h2>
        <div
          aria-hidden="true"
          className={`${pixel.step} ${styles.preview} mt-4 flex min-h-32 flex-col items-center justify-center px-3 py-5 text-center`}
        >
          <span
            className={`font-pixel-hackers max-w-full text-4xl leading-none break-all sm:text-5xl ${typed ? '' : 'opacity-40'}`}
          >
            {typed || 'your-name'}
          </span>
          <span className="mt-3 font-inconsolata text-xs font-bold break-all">
            /u/{typed || 'your-name'}
          </span>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const button = (event.nativeEvent as SubmitEvent).submitter;
            const data = new FormData(event.currentTarget, button);
            startTransition(() => formAction(data));
          }}
          className="mt-3 flex flex-col gap-2"
        >
          <label htmlFor="claimUsername" className="text-sm font-medium">
            Username <span className="font-normal opacity-70">(not your full name)</span>
          </label>
          <div className={`${pixel.stepSmall} ${styles.field} p-[3px]`}>
            <input
              id="claimUsername"
              name="username"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              // enter must not choose between public and private
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.preventDefault();
              }}
              maxLength={usernameMaxLength}
              autoFocus
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={Boolean(error)}
              aria-describedby="claimStatus"
              className="min-h-12 w-full bg-white px-3 text-base text-govuk-black outline-none dark:bg-[#101012] dark:text-white"
            />
          </div>
          <p id="claimStatus" aria-live="polite" className="min-h-5 text-sm">
            {error ? (
              <span className="text-[#a12622] dark:text-red-400">{error}</span>
            ) : availability ? (
              <span className="text-[#00703c] dark:text-green-400">{availability.message}</span>
            ) : null}
          </p>
          <p id="claimFacts" className="text-sm">
            Your page shows your username, picture and shipped projects to anyone with the link. You
            can change this in settings. {slackNameFact}
          </p>
          <div className="mt-1 grid gap-2 sm:grid-cols-2">
            <button
              type="submit"
              name="visibility"
              value="public"
              disabled={pending || !typed}
              className={`${buttonClass} bg-govuk-black text-white dark:bg-[#ecebe8] dark:text-[#0b0c0c]`}
            >
              Claim and show my page
            </button>
            <button
              type="submit"
              name="visibility"
              value="private"
              disabled={pending || !typed}
              className={`${buttonClass} bg-black/10 dark:bg-white/15`}
            >
              Claim, keep it private
            </button>
          </div>
        </form>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4">
          <form method="post" action="/logout">
            <button
              type="submit"
              className={`min-h-11 text-sm underline underline-offset-4 ${slickFocusClass}`}
            >
              Sign out
            </button>
          </form>
          {state.canSkip ? (
            <button
              type="button"
              onClick={() => setSkipped(true)}
              className={`min-h-11 text-sm underline underline-offset-4 ${slickFocusClass}`}
            >
              Do this later
            </button>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}
