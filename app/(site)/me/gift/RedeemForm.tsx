"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { formatShopGiftCode, normalizeShopGiftCode } from "@/lib/shopGiftCode";
import { slickPanelClass } from "../cardFinish";
import PendingLabel from "../PendingLabel";
import { giftBadCodeText, giftButtonClass, giftErrorClass, giftFieldClass } from "./giftStyles";

// redeeming needs delivery details, so this only opens the gift's page
export default function RedeemForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [code, setCode] = useState("");
  const [invalid, setInvalid] = useState(false);

  function openGift(event: React.FormEvent) {
    event.preventDefault();
    const normalized = normalizeShopGiftCode(code);
    setInvalid(!normalized);
    if (normalized) {
      startTransition(() => router.push(`/me/gift/${formatShopGiftCode(normalized)}`));
    }
  }

  return (
    <section className={`${slickPanelClass} grid gap-4 p-5`}>
      <h2 className="text-xl leading-tight font-medium">Got a code?</h2>
      <form onSubmit={openGift} className="grid gap-4">
        <div className="grid gap-1.5">
          <label htmlFor="giftCode" className="sr-only">
            Gift code
          </label>
          <input
            id="giftCode"
            required
            maxLength={40}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="XXXX-XXXX-XXXX"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            className={`${giftFieldClass} h-12 font-inconsolata uppercase tracking-wider`}
          />
        </div>
        {invalid && (
          <p role="alert" className={giftErrorClass}>
            {giftBadCodeText}
          </p>
        )}
        <button type="submit" disabled={pending} aria-busy={pending} className={giftButtonClass}>
          <PendingLabel pending={pending} label="Opening...">
            Redeem
          </PendingLabel>
        </button>
      </form>
    </section>
  );
}
