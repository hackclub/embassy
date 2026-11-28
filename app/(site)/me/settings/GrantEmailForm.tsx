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
          className="w-full border border-[var(--line)] bg-[var(--paper)] px-3.5 py-2.5 text-[0.9375rem] placeholder:text-[var(--muted-ink)] focus-visible:outline-2 focus-visible:outline-offset-2"
        />
        <p aria-live="polite" className="mt-1.5 min-h-5 text-sm">
          {state.error ? (
            <span className="text-[#a12622] dark:text-red-400">
              {state.error}
            </span>
          ) : state.ok ? (
            <span className="text-[var(--muted-ink)]">{state.ok}</span>
          ) : null}
        </p>
      </div>
      <button
        type="submit"
        disabled={pending}
        className="border border-[#17152f] bg-[var(--yellow)] px-4 py-2.5 text-sm font-semibold text-[#17152f] focus-visible:outline-2 focus-visible:outline-offset-2 enabled:hover:shadow-[2px_2px_var(--offset)] disabled:opacity-60"
      >
        {pending ? "Saving..." : "Save"}
      </button>
    </form>
  );
}
