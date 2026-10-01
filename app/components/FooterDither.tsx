"use client";

import { useEffect, useRef } from "react";
import { initPixelBlast } from "@/lib/pixel/PixelBlast";

export default function FooterDither() {
  const rootRef = useRef<HTMLDivElement>(null);

  // Preload three.js + the shader module in parallel with the rest of the
  // page instead of at hydration of this component. The footer is at the very
  // bottom of the document, so its effect fires late in the load — by then the
  // user may already have scrolled to it. Importing on module scope hoists the
  // network request to the initial chunk, which is where it belongs.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let cleanup: (() => void) | null = null;
    try {
      cleanup = initPixelBlast(root, {
        variant: "square",
        pixelSize: 2,
        // Pure white, not the old cream (#fffbf1): the surrounding page grounds
        // are now white, and a warm off-white speckle read as beige against
        // them. Over the green footer the two are near-indistinguishable, so
        // contrast is unchanged.
        color: "#ffffff",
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
        // How many cells light up. The particles are white drawn over
        // the footer's dark green, so this knob controls how much white shows:
        // HIGHER = more white, not less.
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
      }).dispose;
    } catch {
      cleanup = null;
    }
    return () => {
      cleanup?.();
    };
  }, []);

  // The dither already fades out toward the bottom (topFade fills the top and
  // releases as it descends), so clearing the last stretch of it reads as a
  // continuation of that same gradient rather than as a panel behind the text.
  //
  // This is what makes the copy readable: the particles and the footer text are
  // both white, so any speck landing on a glyph erases it. A text-shadow halo
  // was tried first and does not survive `text-sm` uppercase with wide tracking
  // at leading-[2] — the halos of neighbouring lines merge into a smudge, and
  // "NEXT.JS" still lost letters. Clearing the dither is size-independent.
  return (
    <div
      ref={rootRef}
      className="absolute inset-0"
      style={{
        // Fades the texture out across the band the footer copy sits in. Tuned
        // so the fade completes at 58% of the footer: the copy is pushed to the
        // bottom by `mt-auto` and starts around half way down, so clearing only
        // the last 15% left its first lines sitting in the dither.
        maskImage: "linear-gradient(to bottom, #000 0%, #000 30%, transparent 58%)",
        WebkitMaskImage: "linear-gradient(to bottom, #000 0%, #000 30%, transparent 58%)",
      }}
      aria-hidden="true"
    />
  );
}
