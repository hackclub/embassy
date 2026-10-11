"use client";

import Image from "next/image";
import { useRef, useState } from "react";

/**
 * Photo fan: prints rest in black & white; click/tap develops one into full
 * color with a shake, like a fresh print. Developing sticks — later clicks
 * just shake it again. Keyboard reachable via Enter/Space.
 *
 * To add real photos, drop an entry inside the PHOTOS array below. Photos
 * are pre-optimized WebP (max 1200–1600px wide, ~60–270KB) in `public/photos`.
 */
const PHOTOS: { src: string; alt: string; width: number; height: number }[] = [
  { src: "/photos/midnight.webp", alt: "Group photo of Midnight attendees in Vienna", width: 1200, height: 676 },
  { src: "/photos/prototype.webp", alt: "Group photo of Prototype attendees", width: 1200, height: 541 },
  { src: "/photos/hctg.webp", alt: "Group photo of Hack Club: The Game attendees in New York", width: 1200, height: 900 },
  { src: "/photos/sleepover.webp", alt: "Group photo of Sleepover attendees in Chicago", width: 1200, height: 675 },
  { src: "/photos/nexus.webp", alt: "Group photo of Horizons Nexus attendees in San Francisco", width: 1600, height: 543 },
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
                <Image
                  src={photo.src}
                  alt=""
                  aria-hidden="true"
                  width={photo.width}
                  height={photo.height}
                  sizes="(max-width: 768px) 60vw, 340px"
                  loading={n === 1 ? "eager" : "lazy"}
                  fetchPriority={n === 1 ? "high" : "low"}
                  decoding="async"
                />
              ) : null}
            </div>
          </figure>
        );
      })}
    </div>
  );
}
