"use client";

import { useState } from "react";
import { usePopupSignIn } from "@/components/auth/use-popup-sign-in";

export default function StartNowButton() {
  const start = usePopupSignIn();
  const [pending, setPending] = useState(false);

  return (
    <button
      type="button"
      className="govuk-button no-underline"
      disabled={pending}
      onClick={async () => {
        if (pending) return;
        setPending(true);
        try {
          await start("/me");
        } finally {
          setPending(false);
        }
      }}
    >
      Start now
    </button>
  );
}
