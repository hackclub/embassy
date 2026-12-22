"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { shareOrCopy, type ShareOutcome } from "@/lib/shareLink";

export default function ShareButton({
  url,
  label,
  shareTitle,
  className,
  runOnMount = false,
}: {
  // absolute, or a path on this site
  url: string;
  label: string;
  shareTitle?: string;
  className: string;
  runOnMount?: boolean;
}) {
  const [outcome, setOutcome] = useState<ShareOutcome | null>(null);
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const ranOnMount = useRef(false);

  const run = useCallback(async () => {
    const absolute = new URL(url, window.location.origin).toString();
    const next = await shareOrCopy(absolute, shareTitle);
    setOutcome(next);
    setFallbackUrl(next === "failed" ? absolute : null);
  }, [url, shareTitle]);

  useEffect(() => {
    if (!runOnMount || ranOnMount.current) return;
    ranOnMount.current = true;
    buttonRef.current?.focus();
    void run();
  }, [runOnMount, run]);

  useEffect(() => {
    fieldRef.current?.focus();
    fieldRef.current?.select();
    if (fieldRef.current) fieldRef.current.scrollLeft = 0;
  }, [fallbackUrl]);

  return (
    <div className="flex w-full flex-col items-start gap-2">
      <button ref={buttonRef} type="button" onClick={() => void run()} className={className}>
        {label}
      </button>
      <p aria-live="polite" className="text-sm empty:hidden">
        {outcome === "copied"
          ? "Link copied"
          : outcome === "failed"
            ? "Copy the link below."
            : ""}
      </p>
      {fallbackUrl && (
        <input
          ref={fieldRef}
          readOnly
          value={fallbackUrl}
          aria-label="Link to copy"
          onFocus={(event) => event.currentTarget.select()}
          className="w-full rounded-lg border border-black/15 bg-transparent px-3 py-2 text-sm dark:border-white/20"
        />
      )}
    </div>
  );
}
