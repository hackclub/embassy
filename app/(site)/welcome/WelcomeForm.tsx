"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SessionProvider, useSession } from "next-auth/react";
import {
  saveDiscoveryAction,
  type DiscoveryFormState,
} from "@/app/actions/discovery";
import {
  DISCOVERY_DETAIL_MAX_LENGTH,
  DISCOVERY_SOURCES,
  DISCOVERY_SOURCE_LABELS,
  type DiscoverySource,
} from "@/lib/constants";

function Form({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState<
    DiscoveryFormState,
    FormData
  >(saveDiscoveryAction, undefined);
  const [source, setSource] = useState<DiscoverySource | null>(null);
  const { update } = useSession();
  const router = useRouter();
  const advanced = useRef(false);

  useEffect(() => {
    if (state?.ok && !advanced.current) {
      advanced.current = true;
      // The session cookie still carries discoverySource: null. update()
      // triggers the jwt callback, which re-reads the row and re-issues the
      // cookie — only then does the proxy gate let us through to `next`.
      update()
        .catch(() => undefined)
        .finally(() => router.push(next));
    }
  }, [state, update, router, next]);

  return (
    <form action={formAction} className="mt-8 space-y-3" noValidate>
      <div role="radiogroup" aria-label="How did you discover Embassy?">
        {DISCOVERY_SOURCES.map((option) => {
          const checked = source === option;
          return (
            <label
              key={option}
              className={`mb-2 flex cursor-pointer items-center gap-3 border-2 px-4 py-3 transition-colors ${
                checked
                  ? "border-pix-purple bg-pix-purple/10"
                  : "border-pix-ink/20 hover:border-pix-ink/50"
              }`}
            >
              <input
                type="radio"
                name="source"
                value={option}
                checked={checked}
                onChange={() => setSource(option)}
                required
                className="h-4 w-4 accent-[#006b3f]"
              />
              <span className="font-inconsolata text-base font-bold uppercase tracking-wide">
                {DISCOVERY_SOURCE_LABELS[option]}
              </span>
            </label>
          );
        })}
      </div>

      {source === "other" && (
        <div>
          <label
            htmlFor="discovery-detail"
            className="font-inconsolata text-sm font-bold uppercase tracking-wide"
          >
            Where exactly?
          </label>
          <input
            id="discovery-detail"
            name="detail"
            type="text"
            required
            maxLength={DISCOVERY_DETAIL_MAX_LENGTH}
            placeholder="e.g. a Hack Club workshop"
            autoComplete="off"
            className="mt-1 w-full border-2 border-pix-ink/20 bg-white px-4 py-3 font-inconsolata text-base focus:border-pix-purple focus:outline-none"
          />
        </div>
      )}

      {state?.error && (
        <p role="alert" className="text-sm font-bold text-pix-magenta">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending || !source}
        className="gl-btn-primary w-full disabled:cursor-not-allowed disabled:opacity-50"
      >
        {pending ? "Saving…" : "Continue"}
      </button>
    </form>
  );
}

export default function WelcomeForm({ next }: { next: string }) {
  // Scoped here rather than the site layout: this is the only surface that
  // needs a live session client-side (to refresh the cookie after answering).
  return (
    <SessionProvider>
      <Form next={next} />
    </SessionProvider>
  );
}
