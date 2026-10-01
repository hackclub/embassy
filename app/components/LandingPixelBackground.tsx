"use client";

import { useEffect, useRef } from "react";
import { initPixelBlast } from "@/lib/pixel/PixelBlast";

/**
 * Full-page version of the footer dither: cream-on-green Bayer shader,
 * rendered once as a fixed viewport-size layer behind the landing content.
 * `pointer-events-none` keeps all links/details clickable; the animation is
 * ambient-only (the footer keeps its own interactive ripples on other pages).
 */
export default function LandingPixelBackground() {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let cleanup: (() => void) | null = null;
    try {
      cleanup = initPixelBlast(root, {
        variant: "square",
        pixelSize: 8,
        color: "#fffbf1",
        patternScale: 6.6,
        patternDensity: 0.85,
        pixelSizeJitter: 0,
        enableRipples: true,
        rippleSpeed: 0.3,
        rippleThickness: 0.15,
        rippleIntensityScale: 0,
        liquid: false,
        liquidStrength: 0.12,
        liquidRadius: 1.2,
        liquidWobbleSpeed: 5,
        speed: 0.4,
        edgeFade: 0,
        topFade: 0,
        transparent: true,
      }).dispose;
    } catch {
      cleanup = null;
    }
    return () => {
      cleanup?.();
    };
  }, []);

  return (
    <div
      ref={rootRef}
      aria-hidden="true"
      className="landing-pixel-bg pointer-events-none fixed inset-0 z-0 bg-[#006B3F]"
    />
  );
}
