"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/**
 * Scroll-in fade-up wrapper (24px, 220ms, once, 40ms stagger via --i).
 * Starts visible; the hidden state applies only after mount, so no-JS and
 * reduced-motion render the final state immediately.
 */
export default function Reveal({
  children,
  index = 0,
  className = "",
  as: Tag = "div",
}: {
  children: ReactNode;
  index?: number;
  className?: string;
  as?: "div" | "li" | "span";
}) {
  const ref = useRef<HTMLElement>(null);
  const [mounted, setMounted] = useState(false);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let observer: IntersectionObserver | null = null;
    // Settle state after first paint to keep set-state-in-effect happy; the
    // server-rendered content is already visible, this only arms the fade.
    const raf = requestAnimationFrame(() => {
      setMounted(true);
      if (
        (typeof window.matchMedia === "function" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches) ||
        typeof IntersectionObserver === "undefined"
      ) {
        setInView(true);
        return;
      }
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              setInView(true);
              observer?.disconnect();
            }
          }
        },
        { rootMargin: "0px 0px -12% 0px", threshold: 0.08 },
      );
      observer.observe(el);
    });
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, []);

  const state = !mounted ? "" : inView ? "is-in" : "is-pending";
  return (
    <Tag
      ref={ref as never}
      className={`rw-reveal ${state} ${className}`.trim()}
      style={{ "--i": index } as CSSProperties}
    >
      {children}
    </Tag>
  );
}
