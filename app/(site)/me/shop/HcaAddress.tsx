"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { slickFocusClass } from "../cardFinish";
import HcaDetailsPrompt from "../HcaDetailsPrompt";
import { addressHeldMessage } from "@/lib/shopAddressHeld";

export interface MakerAddress {
  line1: string | null;
  line2: string | null;
  city: string | null;
  state: string | null;
  postal: string | null;
  country: string | null;
}

type CheckState = "idle" | "checking" | "needsReauth" | "failed" | "held";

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
      if (result.status === "held") {
        setCheckState("held");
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

  const status =
    checkState === "checking"
      ? "Checking Hack Club Auth…"
      : checkState === "failed"
        ? "Could not reach Hack Club Auth, so this is the address we have saved."
        : checkState === "held"
          ? addressHeldMessage
          : lines.length === 0
            ? "Add one on Hack Club Auth, then fetch it."
            : "This is where we'll post it.";

  return (
    <div>
      <p className="text-sm leading-none font-bold text-govuk-black dark:text-white">
        Address
      </p>
      <div className="mt-1 flex min-h-11 items-start justify-between gap-3 rounded-xl border border-black/15 pl-2.5 text-base md:text-sm dark:border-white/20 dark:bg-input/30">
        <address id={panelId} className="min-w-0 py-2 break-words not-italic md:py-2.75">
          {lines.length === 0
            ? "None saved yet"
            : open
              ? lines.map((line, lineIndex) => (
                  <span key={lineIndex} className="block">
                    {line}
                  </span>
                ))
              : "Hidden"}
        </address>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={open ? "Hide address" : "Show address"}
          className={`min-h-10.5 shrink-0 cursor-pointer rounded-xl px-3 text-sm font-medium underline underline-offset-4 ${slickFocusClass}`}
        >
          {open ? "Hide" : "Show"}
        </button>
      </div>
      <p aria-live="polite" className="mt-1 text-sm text-govuk-text-muted dark:text-white/60">
        {status}
      </p>
      {open && checkState === "needsReauth" && (
        <div className="mt-3">
          <HcaDetailsPrompt redirectTo={redirectTo} insideForm>
            Moved? Fetch your address again to check for changes.
          </HcaDetailsPrompt>
        </div>
      )}
    </div>
  );
}
