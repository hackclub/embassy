"use client";

import { useActionState, useState } from "react";
import { cancelGiftAction, type CancelGiftState } from "@/app/actions/shopGift";
import PendingLabel from "../PendingLabel";
import { giftErrorClass, giftQuietButtonClass } from "./giftStyles";

const initialState: CancelGiftState = {};

export default function CancelGiftButton({ giftId }: { giftId: string }) {
  const [state, action, pending] = useActionState(cancelGiftAction, initialState);
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} className={giftQuietButtonClass}>
        Cancel gift
      </button>
    );
  }

  return (
    <form action={action} className="flex w-full flex-wrap items-center gap-2">
      <input type="hidden" name="giftId" value={giftId} />
      <p className="w-full text-sm">
        Cancel this gift and get your stamps back? The code will stop working.
      </p>
      <button
        type="submit"
        disabled={pending}
        aria-busy={pending}
        className={`${giftQuietButtonClass} border-red-600/50! text-red-800 dark:text-red-300`}
      >
        <PendingLabel pending={pending} label="Canceling...">
          Yes, cancel it
        </PendingLabel>
      </button>
      <button type="button" onClick={() => setConfirming(false)} className={giftQuietButtonClass}>
        Keep it
      </button>
      {state.error && (
        <p role="alert" className={`${giftErrorClass} w-full`}>
          {state.error}
        </p>
      )}
    </form>
  );
}
