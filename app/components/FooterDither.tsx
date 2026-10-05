"use client";

import { useEffect, useRef } from "react";

export default function FooterDither() {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let cancelled = false;
    let dispose: (() => void) | null = null;

    void import("@/lib/pixel/PixelBlast")
      .then(({ initPixelBlast }) => {
        if (cancelled) return;
        try {
          dispose = initPixelBlast(root, {
            variant: "square",
            pixelSize: 2,
            color: "#ffffff",
            patternScale: 2,
            patternDensity: 1.1,
            pixelSizeJitter: 0,
            enableRipples: true,
            rippleSpeed: 0.3,
            rippleThickness: 0.15,
            rippleIntensityScale: 2,
            liquid: false,
            liquidStrength: 0.12,
            liquidRadius: 1.2,
            liquidWobbleSpeed: 5,
            speed: 0.5,
            edgeFade: 0,
            topFade: 0.85,
            transparent: true,
          }).dispose;
        } catch {
          dispose = null;
        }
      })
      .catch(() => {
      });

    return () => {
      cancelled = true;
      dispose?.();
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className="absolute inset-0"
      style={{
        maskImage: "linear-gradient(to bottom, #000 0%, #000 30%, transparent 58%)",
        WebkitMaskImage: "linear-gradient(to bottom, #000 0%, #000 30%, transparent 58%)",
      }}
      aria-hidden="true"
    />
  );
}
