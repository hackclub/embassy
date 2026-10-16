"use client";

import { useEffect, useState } from "react";

// Classic Konami: ↑↑↓↓←→←→ B A
const SEQUENCE = [
  "ArrowUp",
  "ArrowUp",
  "ArrowDown",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowLeft",
  "ArrowRight",
  "b",
  "a",
];

const COLORS = ["#FFD21F", "#D92B45", "#01BBFF", "#006B3F", "#FF8A00"];

/**
 * Konami-code easter egg. Entering the code fires real physics-based
 * confetti (canvas-confetti, loaded on demand so the landing bundle stays
 * lean) and slams an oversized VISA APPROVED stamp card with a Start now
 * link. Esc dismisses; the card auto-dismisses. Reduced-motion users get
 * the card with no confetti via disableForReducedMotion.
 */
export default function KonamiEgg() {
  const [fired, setFired] = useState(false);

  useEffect(() => {
    let pos = 0;
    let hinted = false;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      pos = key === SEQUENCE[pos] ? pos + 1 : key === SEQUENCE[0] ? 1 : 0;
      if (pos === SEQUENCE.length) {
        pos = 0;
        setFired(true);
      }
    };
    const onFirstKey = () => {
      if (!hinted) {
        hinted = true;
        console.log("%cpsst — try the konami code ↑↑↓↓←→←→BA", "font-weight:bold");
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keydown", onFirstKey, { once: true });
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keydown", onFirstKey);
    };
  }, []);

  useEffect(() => {
    if (!fired) return;
    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    (async () => {
      const { default: confetti } = await import("canvas-confetti");
      if (cancelled) return;
      const base = {
        colors: COLORS,
        shapes: ["square", "circle"] as ("square" | "circle")[],
        scalar: 0.95,
        zIndex: 300,
        disableForReducedMotion: true,
      };
      // Center pop, then side cannons for the full celebration arc.
      confetti({ ...base, particleCount: 130, spread: 100, origin: { y: 0.6 } });
      timers.push(
        setTimeout(() => {
          if (!cancelled)
            confetti({ ...base, particleCount: 70, angle: 60, spread: 60, origin: { x: 0, y: 0.7 } });
        }, 250),
      );
      timers.push(
        setTimeout(() => {
          if (!cancelled)
            confetti({ ...base, particleCount: 70, angle: 120, spread: 60, origin: { x: 1, y: 0.7 } });
        }, 400),
      );
    })();
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFired(false);
    };
    window.addEventListener("keydown", onEsc);
    const t = setTimeout(() => setFired(false), 7000);
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      window.removeEventListener("keydown", onEsc);
      clearTimeout(t);
    };
  }, [fired]);

  if (!fired) return null;

  return (
    <div className="embassy-konami" role="dialog" aria-label="Secret visa approved">
      <div className="embassy-konami__card">
        <div className="embassy-konami__stamp" aria-hidden="true">
          Visa approved
        </div>
        <p>Konami clearance granted.</p>
        <a href="/submit" className="start-now start-now--green">
          Start now
        </a>
      </div>
    </div>
  );
}
