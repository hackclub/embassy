"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { safeNext } from "@/lib/safe-next";

function PopupCloseInner() {
  const searchParams = useSearchParams();
  const next = safeNext(searchParams.get("next"));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!window.opener) {
      window.location.href = next;
      return;
    }
    try {
      window.opener.postMessage(
        { type: "embassy:auth-complete", next },
        window.location.origin,
      );
    } catch {
    }
    window.close();
    const id = window.setTimeout(() => {
      if (!window.closed) setFailed(true);
    }, 400);
    return () => window.clearTimeout(id);
  }, [next]);

  useEffect(() => {
    if (!failed) return;
    const id = window.setTimeout(() => {
      window.location.href = next;
    }, 1500);
    return () => window.clearTimeout(id);
  }, [failed, next]);

  return (
    <div className="grid min-h-svh place-items-center bg-muted/40 p-6">
      <div className="text-center">
        <p className="text-lg font-semibold">Signed in</p>
        <p className="mt-1 text-sm text-muted-foreground">
          You can close this window — returning you now…
        </p>
        <a href={next} className="mt-4 inline-block text-sm underline">
          Continue
        </a>
      </div>
    </div>
  );
}

export default function PopupClosePage() {
  return (
    <Suspense>
      <PopupCloseInner />
    </Suspense>
  );
}
