"use client";

import { useEffect, useState } from "react";

const OPTIONS = [
  "spills",
  "hackatime",
  "next.js",
  "vercel",
  "friendship and love",
  "the power of awestruck",
  "kiwis",
  "blackberry jam",
  "acrylic from canal plastics",
  "horse feed electrolytes",
  "pear and prosciutto croissants",
  "eggz",
];

const SLOW_MS = 2500;
const FADE_MS = 200;

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

// The words rotate forever, which is WCAG 2.2 SC 2.2.2: a screen reader or
// magnifier user has no way to hold a word still and read it, and the interval
// keeps this subtree awake for the life of the page. The rotation is unchanged
// for everyone else — it just stops when someone points at it, takes focus, or
// has asked for less motion.
function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const query = window.matchMedia(REDUCED_MOTION);
    const sync = () => setReduced(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  return reduced;
}

export default function MadeWith() {
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(true);
  const [held, setHeld] = useState(false);
  const reducedMotion = usePrefersReducedMotion();

  // Hover, focus and reduced motion all stop the rotation. Reduced motion
  // means the interval is never created at all, so nothing is polling.
  const running = !held && !reducedMotion;

  useEffect(() => {
    if (!running) return;

    let fading = false;
    let swap: ReturnType<typeof setTimeout> | undefined;
    const id = setInterval(() => {
      if (fading) return;
      fading = true;
      setVisible(false);
      swap = setTimeout(() => {
        setIndex((i) => (i + 1) % OPTIONS.length);
        setVisible(true);
        fading = false;
      }, FADE_MS);
    }, SLOW_MS);

    // Both timers go, so a swap in flight can never rewrite the word after the
    // rotation has been held.
    return () => {
      clearInterval(id);
      if (swap !== undefined) clearTimeout(swap);
    };
  }, [running]);

  return (
    <span
      className="pointer-events-auto"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      made with{" "}
      <span
        className="font-hc inline-block transition-opacity duration-200"
        style={{ opacity: visible ? 1 : 0 }}
      >
        {OPTIONS[index]}
      </span>
    </span>
  );
}
