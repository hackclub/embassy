"use client";

import { useRef, useState } from "react";

/**
 * Photo fan: prints rest in black & white; click/tap develops one into full
 * color with a shake, like a fresh print. Developing sticks — later clicks
 * just shake it again. Keyboard reachable via Enter/Space.
 *
 * To add real photos, drop an <img> inside .embassy-photo__frame in the
 * PHOTOS array below.
 */
const PHOTOS: { src: string; alt: string }[] = [
  { src: "/photos/midnight.jpg", alt: "Group photo of Midnight attendees in Vienna" },
  { src: "/photos/prototype.png", alt: "Group photo of Prototype attendees" },
  { src: "/photos/hctg.jpg", alt: "Group photo of Hack Club: The Game attendees in New York" },
  { src: "/photos/sleepover.jpg", alt: "Group photo of Sleepover attendees in Chicago" },
  { src: "/photos/nexus.png", alt: "Group photo of Horizons Nexus attendees in San Francisco" },
];

export default function PhotoFan() {
  const [shaken, setShaken] = useState<number | null>(null);
  const [developed, setDeveloped] = useState<Set<number>>(new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activate = (n: number) => {
    setDeveloped((cur) => {
      if (cur.has(n)) return cur;
      const next = new Set(cur);
      next.add(n);
      return next;
    });
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setShaken(null);
    if (timer.current) clearTimeout(timer.current);
    // Separate tasks so re-clicks restart the keyframe; timers (not rAF)
    // so it also replays when rAF is throttled in a background tab.
    timer.current = setTimeout(() => {
      setShaken(n);
      timer.current = setTimeout(() => setShaken(null), 650);
    }, 30);
  };

  return (
    <div className="embassy-photos__strip">
      {[1, 2, 3, 4, 5].map((n) => {
        const isDev = developed.has(n);
        const photo = PHOTOS[n - 1];
        return (
          <figure
            className={`embassy-photo${shaken === n ? " is-shaken" : ""}${isDev ? " is-developed" : ""}`}
            key={n}
            tabIndex={0}
            role="button"
            aria-label={photo ? photo.alt : `Photo ${n}`}
            onClick={() => activate(n)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                activate(n);
              }
            }}
          >
            <div className="embassy-photo__frame">
              {photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photo.src} alt="" aria-hidden="true" />
              ) : null}
            </div>
          </figure>
        );
      })}
    </div>
  );
}
