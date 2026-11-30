"use client";

import { useActionState } from "react";
import {
  saveGrantEmailAction,
  type SettingsActionState,
} from "@/app/actions/settings";

const initialState: SettingsActionState = {};

export default function GrantEmailForm({
  grantEmail,
  loginEmail,
}: {
  grantEmail: string | null;
  loginEmail: string | null;
}) {
  const [state, formAction, pending] = useActionState(
    saveGrantEmailAction,
    initialState,
  );

  return (
    <form
      action={formAction}
      className="flex flex-col gap-2 sm:flex-row sm:items-start"
    >
      <div className="flex-1">
        <label htmlFor="grantEmail" className="sr-only">
          HCB grant email
        </label>
        <input
          id="grantEmail"
          name="grantEmail"
          type="email"
          defaultValue={grantEmail ?? ""}
          placeholder={loginEmail ?? "you@example.com"}
          maxLength={254}
          autoComplete="email"
          className="w-full rounded-[10px] border border-black/12 bg-black/[0.035] px-3.5 py-2.5 text-[0.9375rem] outline-none placeholder:text-black/40 hover:border-black/20 focus:border-govuk-black focus:shadow-[0_0_0_3px_rgba(0,0,0,0.08)] dark:border-white/15 dark:bg-white/[0.06] dark:placeholder:text-white/40 dark:hover:border-white/25 dark:focus:border-white dark:focus:shadow-[0_0_0_3px_rgba(255,255,255,0.12)]"
        />
        <p aria-live="polite" className="mt-1.5 min-h-5 text-sm">
          {state.error ? (
            <span className="text-[#a12622] dark:text-red-400">
              {state.error}
            </span>
          ) : state.ok ? (
            <span className="text-govuk-text-muted">{state.ok}</span>
          ) : null}
        </p>
      </div>
      <button
        type="submit"
        disabled={pending}
        className="rounded-[10px] bg-govuk-black px-4.5 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60 dark:bg-white dark:text-black"
      >
        {pending ? "Saving..." : "Save"}
      </button>
    </form>
  );
}
