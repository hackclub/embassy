"use client";

import { useEffect, useRef } from "react";

export default function FooterDither() {
  const rootRef = useRef<HTMLDivElement>(null);

  // The WebGL module (three.js + the shader) is loaded on demand rather than
  // as a static import. The footer sits at the bottom of the document, so
  // there is nothing to gain from paying for it in the initial chunk — and a
  // static import here put three.js into a shared chunk loaded by every route,
  // including /admin/* and /track/[token], which render no site chrome.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    // Continuously animating shader: respect the OS-level motion preference
    // the same way GliderHero does. The dither band is decorative.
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
            // Pure white: page grounds are white and a warm off-white speckle read as
            // beige. Over the green footer the two are near-indistinguishable.
            color: "#ffffff",
            // uv is quantised per 16px cell, so neighbouring cells share a noise
            // value. A high scale made lit cells cluster into blobs with dead green
            // between them; 2 varies slowly enough for an even grain. Coverage is
            // set by patternDensity instead.
            patternScale: 2,
            // How many cells light up. Particles are white on dark green, so HIGHER
            // = more white, not less.
            //
            // A cell lights on `step(0.5, feed + bayer)`, where
            //   feed  = base + (D - 0.5) * 0.3, base averaging about -0.15
            //   bayer = Bayer8(...) - 0.5, topping out at 0.484
            // so at the mean, roughly (0.5 - feed) of the ordered-dither range has
            // to be covered before a cell lights at all:
            //   D = 1.5 → feed ≈ 0.15 → ~15% of cells lit (specky)
            //   D = 1.1 → feed ≈ 0.03 → ~3%  lit, sparse scatter
            //   D = 0.5 → feed ≈ -0.15 → 0% lit, flat green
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
        // Chunk load failed (offline, blocked, stale deploy): the footer just
        // renders without the dither.
      });

    return () => {
      cancelled = true;
      dispose?.();
    };
  }, []);

  // The dither already fades toward the bottom (topFade), so clearing the last
  // stretch of it reads as a continuation of the same gradient. Particles and
  // footer text are both white, so any speck landing on a glyph erases it.
  // A text-shadow halo does not work here: halos of neighbouring lines merge
  // into a smudge at wide tracking and leading-[2].
  return (
    <div
      ref={rootRef}
      className="absolute inset-0"
      style={{
        // Fades the texture out across the band the footer copy sits in. The copy is
        // pushed to the bottom by `mt-auto` and starts around half way down.
        maskImage: "linear-gradient(to bottom, #000 0%, #000 30%, transparent 58%)",
        WebkitMaskImage: "linear-gradient(to bottom, #000 0%, #000 30%, transparent 58%)",
      }}
      aria-hidden="true"
    />
  );
}
