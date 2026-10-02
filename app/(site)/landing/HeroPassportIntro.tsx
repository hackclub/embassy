"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";

/**
 * The hero passport, flown in on every page load: it starts at the centre of
 * the viewport, slightly enlarged, and travels to its natural spot in the hero
 * art column while settling to its resting size.
 *
 * The offset is measured live on mount, since the art column moves with the
 * breakpoint. The flight runs on the Web Animations API, so no animation state
 * lives in React.
 */
export default function HeroPassportIntro() {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let flight: Animation | undefined;
    // requestAnimationFrame (same pattern as app/Scramble.tsx): measure and
    // start only once layout has settled after first paint.
    const raf = requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect();
      // Reduced motion, or a box that isn't laid out (background tab at load):
      // just appear in place, no flight.
      if (
        window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
        rect.width === 0
      ) {
        el.style.opacity = "";
        return;
      }
      const dx = window.innerWidth / 2 - (rect.left + rect.width / 2);
      const dy = window.innerHeight / 2 - (rect.top + rect.height / 2);
      // Start enlarged, but never wider than 90% of the viewport: on a phone the
      // resting tile is already most of the screen, so a fixed zoom overflows.
      const scale = Math.min(1.45, (window.innerWidth * 0.9) / rect.width);
      el.style.opacity = "";
      // A beat mid-flight: the tile travels to just under halfway, holds ~16% of the
      // run (the duplicated keyframe), then finishes. The hold needs explicit
      // offsets or WAAPI spaces the four frames evenly and the pause vanishes.
      const mx = dx * 0.45;
      const my = dy * 0.45;
      const midScale = 1 + (scale - 1) * 0.45;
      const mid = `translate(${mx}px, ${my}px) scale(${midScale})`;
      flight = el.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, offset: 0 },
          { transform: mid, offset: 0.42 },
          { transform: mid, offset: 0.58 },
          { transform: "translate(0px, 0px) scale(1)", offset: 1 },
        ],
        { duration: 1400, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
      );
    });
    return () => {
      cancelAnimationFrame(raf);
      flight?.cancel();
    };
  }, []);

  return (
    <span
      ref={ref}
      className="embassy-hero__passport-fly"
      style={{ opacity: 0 }}
    >
      <Image
        src="/embassy-passport.png"
        alt="A pixel-art Hack Club Passport"
        width={550}
        height={590}
        priority
      />
    </span>
  );
}
