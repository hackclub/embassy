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
        color: "#fffbf1",
        // Spatial frequency of the noise, and the cause of the remaining
        // patches. `fbm2` samples `vnoise(uv * uScale)` and uv is quantised per
        // 16px cell, so neighbouring cells share a noise value. At 4.5 the noise
        // turned over every ~1/4.5 of the footer's height, which clustered the
        // lit cells into distinct blobs with dead green between them — the
        // "patches". Dropping the scale makes the noise vary slowly enough that
        // adjacent cells land on near-identical values, so the sparse cream
        // spreads into an even grain with no clumps. Coverage is unchanged:
        // that is set by patternDensity below.
        patternScale: 2,
        // How many cells light up. The particles are cream (#fffbf1) drawn over
        // the footer's dark green, so this knob controls how much cream shows:
        // HIGHER = more cream, not less.
        //
        // A cell lights on `step(0.5, feed + bayer)`, where
        //   feed  = base + (D - 0.5) * 0.3, base averaging about -0.15
        //   bayer = Bayer8(...) - 0.5, topping out at 0.484
        // so at the mean, roughly (0.5 - feed) of the ordered-dither range has
        // to be covered before a cell lights at all:
        //   D = 1.5 → feed ≈ 0.15 → ~15% of cells lit (the original, specky)
        //   D = 1.1 → feed ≈ 0.03 → ~3%  lit, a much sparser scatter
        //   D = 0.5 → feed ≈ -0.15 → 0% lit; the dither disappears entirely and
        //                      the footer becomes flat green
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
