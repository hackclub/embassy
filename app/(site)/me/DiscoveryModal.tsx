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
import { useBodyScrollLock } from "./useBodyScrollLock";
import { useModalFocus } from "./useModalFocus";

function Form() {
  const [state, formAction, pending] = useActionState<
    DiscoveryFormState,
    FormData
  >(saveDiscoveryAction, undefined);
  const [source, setSource] = useState<DiscoverySource | null>(null);
  const { update } = useSession();
  const router = useRouter();
  const advanced = useRef(false);
  useBodyScrollLock(true);
  /* aria-modal="true" on this panel was a promise nothing kept: no focus trap,
     no initial focus, no restore, so Tab walked out onto the page behind while
     AT believed that page did not exist. And this modal is not optional, the
     layout opens it for anyone without a discoverySource, so every maker hits
     it. There is nowhere to go, hence closeOnEscape false. */
  const panelRef = useModalFocus<HTMLDivElement>(false);

  useEffect(() => {
    if (state?.ok && !advanced.current) {
      advanced.current = true;
      // update() with no arguments only re-fetches the session, the jwt
      // callback re-reads the row only when the update carries data. Pass
      // the answer through, then refresh: the layout re-reads the row and
      // the modal unmounts. No navigation, so no proxy round trip.
      update({ discoverySource: source })
        .catch(() => undefined)
        .finally(() => router.refresh());
    }
  }, [state, update, router, source]);

  return (
    <div className="game-popup-backdrop" role="presentation">
      <div
        ref={panelRef}
        className="game-popup"
        role="dialog"
        aria-modal="true"
        aria-label="How did you discover Embassy?"
      >
        <p className="font-inconsolata text-sm font-bold uppercase tracking-[0.2em] text-pix-purple">
          One quick question
        </p>
        <h2 className="mt-2 font-pixel-hackers text-3xl leading-none text-black">
          How did you discover Embassy?
        </h2>
        <p className="mt-3 text-sm text-black/60">
          Asked once, never again. It helps us understand where makers come
          from.
        </p>
        <form action={formAction} className="mt-6 space-y-3" noValidate>
          <div role="radiogroup" aria-label="How did you discover Embassy?">
            {DISCOVERY_SOURCES.map((option) => {
              const checked = source === option;
              return (
                <label
                  key={option}
                  className={`mb-2 flex cursor-pointer items-center gap-3 border-2 px-4 py-3 transition-colors ${
                    checked
                      ? "border-[#006b3f] bg-[#006b3f]/10"
                      : "border-black/20 hover:border-black/50"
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
                  <span className="font-inconsolata text-base font-bold uppercase tracking-wide text-black">
                    {DISCOVERY_SOURCE_LABELS[option]}
                  </span>
                </label>
              );
            })}
          </div>

          {source === "other" && (
            <div>
              <label
                htmlFor="discovery-detail-modal"
                className="font-inconsolata text-sm font-bold uppercase tracking-wide text-black"
              >
                Where exactly?
              </label>
              <input
                id="discovery-detail-modal"
                name="detail"
                type="text"
                required
                maxLength={DISCOVERY_DETAIL_MAX_LENGTH}
                placeholder="e.g. a Hack Club workshop"
                autoComplete="off"
                className="mt-1 w-full border-2 border-black/20 bg-white px-4 py-3 font-inconsolata text-base text-black focus:border-[#006b3f] focus:outline-none"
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
      </div>
    </div>
  );
}

export default function DiscoveryModal() {
  // Scoped here rather than a shared layout: this is the only surface needing
  // a live session client-side, to heal the cookie after answering.
  return (
    <SessionProvider>
      <Form />
    </SessionProvider>
  );
}
