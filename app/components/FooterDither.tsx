"use client";

import { useEffect, useRef } from "react";
import { initPixelBlast } from "@/lib/pixel/PixelBlast";

export default function FooterDither() {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let cleanup: (() => void) | null = null;
    try {
      cleanup = initPixelBlast(root, {
        variant: "square",
        pixelSize: 2,
        color: "#7d3bff",
        patternScale: 4.5,
        patternDensity: 1.5,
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
      });
    } catch {
      cleanup = null;
    }
    return () => {
      cleanup?.();
    };
  }, []);

  return <div ref={rootRef} className="absolute inset-0" aria-hidden="true" />;
}
