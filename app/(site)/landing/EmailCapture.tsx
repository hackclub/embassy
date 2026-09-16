"use client";

import { useActionState } from "react";
import { joinWaitlistAction } from "@/app/actions/waitlist";

export default function EmailCapture() {
  const [state, action, pending] = useActionState(joinWaitlistAction, undefined);

  if (state?.ok) {
    return (
      <p
        role="status"
        className="inline-flex items-center gap-2 border-2 border-black bg-black px-5 py-3 font-inconsolata text-sm font-bold uppercase tracking-[0.12em] text-[var(--color-pix-ink)]"
      >
        <span aria-hidden="true" className="text-[var(--color-pix-yellow)]">
          ✓
        </span>
        {state.ok}
      </p>
    );
  }

  return (
    <form action={action} className="flex max-w-md flex-col gap-2" noValidate>
      <div className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="landing-email" className="sr-only">
          Email
        </label>
        <input
          id="landing-email"
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder="you@hackclub.com"
          className="min-w-0 flex-1 border-2 border-black bg-white/70 px-4 py-3 font-inconsolata text-sm font-bold text-black placeholder:text-black/40 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[var(--color-pix-purple)]"
        />
        <button
          type="submit"
          disabled={pending}
          className="shrink-0 border-2 border-black bg-black px-6 py-3 font-inconsolata text-sm font-bold uppercase tracking-[0.12em] text-[var(--color-pix-ink)] transition-colors hover:bg-[var(--color-pix-purple)] hover:text-white disabled:opacity-50"
        >
          {pending ? "Joining…" : "Notify me"}
        </button>
      </div>
      {state?.error && (
        <p role="alert" className="font-inconsolata text-xs font-bold uppercase tracking-[0.12em] text-pix-purple">
          {state.error}
        </p>
      )}
    </form>
  );
}
