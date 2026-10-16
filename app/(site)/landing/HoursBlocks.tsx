"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The 7-hour tracker: 7 squares that fill with yellow one by one (120ms
 * stagger) when scrolled into view. Reduced motion shows them filled at once.
 */
export default function HoursBlocks() {
  const ref = useRef<HTMLUListElement>(null);
  const [lit, setLit] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (
      (typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) ||
      typeof IntersectionObserver === "undefined"
    ) {
      // Settle state after first paint to keep set-state-in-effect happy.
      const raf = requestAnimationFrame(() => setLit(7));
      return () => cancelAnimationFrame(raf);
    }
    let timers: number[] = [];
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer.disconnect();
          // Staggered fill, one block per 120ms.
          timers = Array.from({ length: 7 }, (_, i) =>
            window.setTimeout(() => setLit(i + 1), i * 120),
          );
        }
      },
      { threshold: 0.4 },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      timers.forEach(clearTimeout);
    };
  }, []);

  return (
    <>
      <ul ref={ref} className="rw-blocks" aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => (
          <li key={i} className={i < lit ? "is-lit" : ""} />
        ))}
      </ul>
      <p className="rw-blocks__label">7 / 7 HOURS</p>
    </>
  );
}
