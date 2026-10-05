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
