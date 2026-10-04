"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { safeNext } from "@/lib/safe-next";

function PopupCloseInner() {
  const searchParams = useSearchParams();
  // One validator for every `?next=` sink in the app. This page used to
  // hand-roll `startsWith("/") && !startsWith("//")`, which browsers defeat:
  // `\` resolves as `/` for special schemes, so `/\evil.com` passed and all
  // three sinks below (`location.href` twice, and the rendered `<a href>`) sent
  // the visitor to https://evil.com/. The route is in PUBLIC_PATHS, so no
  // session is required to reach it. safeNext compares the *parsed* origin,
  // which no separator or encoding trick gets past — see lib/safe-next.ts.
  // Importable from a client component: plain module, no "use server", no
  // server-only dependencies.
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
      // cross-origin opener: fall through to full redirect below
    }
    window.close();
    // If the browser refused to close (or postMessage failed), navigate
    // this window to the destination after a beat.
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
