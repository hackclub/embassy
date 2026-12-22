"use client";

import { useEffect, useState } from "react";

export default function CopyButton({
  label,
  text,
  path,
  className,
}: {
  label: string;
  text?: string;
  path?: string;
  className: string;
}) {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);

  useEffect(() => {
    if (result !== "copied") return;
    const timer = setTimeout(() => setResult(null), 1500);
    return () => clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(path ? `${window.location.origin}${path}` : (text ?? ""));
      setResult("copied");
    } catch {
      setResult("failed");
    }
  }

  return (
    <button type="button" onClick={copy} className={className}>
      <span aria-live="polite">
        {result === "copied" ? "Copied!" : result === "failed" ? "Couldn't copy" : label}
      </span>
    </button>
  );
}
