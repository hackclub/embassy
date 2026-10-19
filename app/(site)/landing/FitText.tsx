"use client";

import { useEffect, useRef, type CSSProperties } from "react";

export default function FitText({
  text,
  className = "",
  ariaLabel,
  staggerMs = 0,
  min = 8,
  max = 2000,
}: {
  text: string;
  className?: string;
  ariaLabel?: string;
  staggerMs?: number;
  min?: number;
  max?: number;
}) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let dead = false;

    const fit = () => {
      if (dead) return;
      el.style.fontSize = `${min}px`;
      const target = el.clientWidth;
      if (target === 0) return;
      let lo = min;
      let hi = max;
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        el.style.fontSize = `${mid}px`;
        if (el.scrollWidth <= target) lo = mid;
        else hi = mid;
      }
      el.style.fontSize = `${lo}px`;
    };

    fit();
    document.fonts?.ready.then(fit).catch(() => {});
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
    ro?.observe(el);
    window.addEventListener("resize", fit);
    return () => {
      dead = true;
      ro?.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [min, max, text]);

  return (
    <span ref={ref as never} className={className} aria-label={ariaLabel}>
      {[...text].map((letter, i) => (
        <span
          key={i}
          aria-hidden={ariaLabel ? true : undefined}
          style={staggerMs ? ({ "--d": `${i * staggerMs}ms` } as CSSProperties) : undefined}
        >
          {letter}
        </span>
      ))}
    </span>
  );
}
