"use client";

import { useEffect, useRef, useState } from "react";
import { wrappedYear } from "./wrappedFormat";

const variantClasses = {
  big: "w-full bg-[var(--wrappedInk)] px-6 py-4 text-xl text-[var(--wrappedBase)]",
  pill: "bg-[var(--wrappedInk)] px-5 py-2 text-sm text-[var(--wrappedBase)]"
};

export default function ShareButton({
  shareUrl,
  variant = "big"
}: {
  shareUrl: string;
  variant?: "big" | "pill";
}) {
  const [message, setMessage] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  function announce(text: string) {
    setMessage(text);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setMessage(""), 2500);
  }

  async function share() {
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: `my ${wrappedYear} wrapped`, url: shareUrl });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      announce("link copied");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      announce("could not share, copy the link from the address bar instead");
    }
  }

  return (
    <div className={`flex items-center gap-1 ${variant === "pill" ? "flex-col-reverse" : "flex-col"}`}>
      <button
        type="button"
        onClick={share}
        className={`rounded-full font-bold transition-transform active:scale-95 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-current ${variantClasses[variant]}`}
      >
        {variant === "big" ? "share your wrapped" : "share"}
      </button>
      <p aria-live="polite" className="min-h-5 text-sm font-bold">
        {message}
      </p>
    </div>
  );
}
