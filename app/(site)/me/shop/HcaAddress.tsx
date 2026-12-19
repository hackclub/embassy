"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import HcaDetailsPrompt from "../HcaDetailsPrompt";

export interface MakerAddress {
  line1: string | null;
  line2: string | null;
  city: string | null;
  state: string | null;
  postal: string | null;
  country: string | null;
}

type CheckState = "idle" | "checking" | "needsReauth" | "failed";

const recheckAfterMs = 30_000;

export function addressLines(
  address: MakerAddress | null | undefined,
): string[] {
  if (!address) return [];
  const cityLine = [address.city, address.state].filter(Boolean).join(", ");
  const locality = [cityLine, address.postal].filter(Boolean).join(" ");
  return [address.line1, address.line2, locality, address.country].filter(
    (line): line is string => Boolean(line),
  );
}

function sameAddress(
  left: MakerAddress | null,
  right: MakerAddress | null,
): boolean {
  return addressLines(left).join("\n") === addressLines(right).join("\n");
}

export function HcaAddress({
  address,
  redirectTo,
}: {
  address?: MakerAddress | null;
  redirectTo: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [freshAddress, setFreshAddress] = useState<
    MakerAddress | null | undefined
  >(undefined);
  const [checkState, setCheckState] = useState<CheckState>("idle");
  const lastCheckedAt = useRef<number | null>(null);
  const panelId = useId();
  const shownAddress =
    freshAddress === undefined ? (address ?? null) : freshAddress;
  const lines = addressLines(shownAddress);

  async function checkHackClubAuth() {
    lastCheckedAt.current = Date.now();
    setCheckState("checking");
    try {
      const response = await fetch("/api/me/address/refresh", {
        method: "POST",
      });
      if (!response.ok) {
        setCheckState("failed");
        return;
      }
      const result = (await response.json()) as {
        status?: string;
        address?: MakerAddress | null;
      };
      if (result.status === "needs_reauth") {
        setCheckState("needsReauth");
        return;
      }
      if (result.status !== "ok") {
        setCheckState("failed");
        return;
      }
      const checkedAddress = result.address ?? null;
      setFreshAddress(checkedAddress);
      setCheckState("idle");
      if (!sameAddress(shownAddress, checkedAddress)) router.refresh();
    } catch {
      setCheckState("failed");
    }
  }

  function toggle() {
    const opening = !open;
    setOpen(opening);
    if (!opening || checkState === "checking") return;
    const last = lastCheckedAt.current;
    if (last === null || Date.now() - last > recheckAfterMs)
      void checkHackClubAuth();
  }

  return (
    <div>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg text-left text-sm font-medium text-govuk-black focus:outline-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue dark:text-white"
      >
        <span>Your HCA address</span>
        <span
          aria-hidden="true"
          className="text-xs font-bold tracking-widest text-govuk-blue uppercase"
        >
          {open ? "Hide" : "Show"}
        </span>
      </button>
      {open ? (
        <div id={panelId} className="mt-2" aria-live="polite">
          {checkState === "checking" && (
            <p className="mb-2 text-sm text-govuk-text-muted dark:text-white/60">
              Checking Hack Club Auth…
            </p>
          )}
          {checkState === "failed" && (
            <p className="mb-2 text-sm text-govuk-text-muted dark:text-white/60">
              Could not reach Hack Club Auth, so this is the address we have
              saved.
            </p>
          )}
          {checkState === "needsReauth" && (
            <HcaDetailsPrompt redirectTo={redirectTo} insideForm>
              To check for changes to your address, use the Fetch from Hack Club
              Auth button.
            </HcaDetailsPrompt>
          )}
          {lines.length === 0 ? (
            <p className="text-sm text-govuk-text-muted dark:text-white/60">
              There is no address on your Hack Club account yet, so we have
              nowhere to post this. Add one to your Hack Club account, then
              fetch it from Hack Club Auth and it will show up here. If you are
              buying a passport we will email you a link to confirm where it
              ships.
            </p>
          ) : (
            <>
              <address className="text-sm leading-relaxed text-govuk-black not-italic dark:text-white">
                {lines.map((line, lineIndex) => (
                  <span key={lineIndex} className="block">
                    {line}
                  </span>
                ))}
              </address>
              <p className="mt-1 text-sm text-govuk-text-muted dark:text-white/60">
                This is the address on your Hack Club account. Staff use it to
                post the prize, and for a passport we still email you a link to
                confirm where it ships.
              </p>
            </>
          )}
        </div>
      ) : (
        <p className="mt-1 text-sm text-govuk-text-muted dark:text-white/60">
          {lines.length === 0
            ? "None on file yet."
            : "Hidden. We post the prize here."}
        </p>
      )}
    </div>
  );
}
