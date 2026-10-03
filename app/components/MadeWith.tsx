"use client";

import { useEffect, useState } from "react";

const OPTIONS = [
  "CVEs",
  "hackatime",
  "next.js",
  "orchard",
  "friendship and love",
  "the power of hack clubbers",
  "heidi",
  "blahaj",
  "acrylic from canal plastics",
  "cloud on 6 cans of monster",
  "barnav with a knife (for some reason?)",
  "late nights",
];

const SLOW_MS = 2500;
const FAST_MS = 500;
const FADE_MS = 200;

export default function MadeWith() {
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(true);
  const [fast, setFast] = useState(false);

  useEffect(() => {
    let fading = false;
    const id = setInterval(
      () => {
        if (fading) return;
        fading = true;
        setVisible(false);
        setTimeout(() => {
          setIndex((i) => (i + 1) % OPTIONS.length);
          setVisible(true);
          fading = false;
        }, FADE_MS);
      },
      fast ? FAST_MS : SLOW_MS,
    );
    return () => clearInterval(id);
  }, [fast]);

  return (
    <span
      className="pointer-events-auto"
      onMouseEnter={() => setFast(true)}
      onMouseLeave={() => setFast(false)}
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
