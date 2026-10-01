"use client";

import { useEffect, useRef } from "react";
import {
  initGliderShader,
  DITHER_BAND_ROWS,
  GLIDER_CELL_SIZE,
} from "@/lib/pixel/gliderSim";
import DitherBand from "./DitherBand";

const bandPx = DITHER_BAND_ROWS * GLIDER_CELL_SIZE;

export default function GliderHero({
  children,
  className = "",
  tone = "ink",
  dither = true,
}: {
  children: React.ReactNode;
  className?: string;
  /** "govuk" recolours the pixellated areas (band ink + glider cells) to
      GOV.UK green; "ink" keeps the original black. */
  tone?: "ink" | "govuk";
  /** Set false to run the sim without the dither band (gliders fall off the
      hero's bottom edge instead of landing in the ramp). */
  dither?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bandRef = useRef<HTMLDivElement>(null);
  const govuk = tone === "govuk";
  const sectionStyle = {
    paddingBottom: dither ? `calc(${bandPx}px + 2.5rem)` : "2.5rem",
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let cleanup: (() => void) | null = null;
    try {
      cleanup = initGliderShader(canvas, {
        cellSize: GLIDER_CELL_SIZE,
        speedMs: 100,
        ditherRows: dither ? DITHER_BAND_ROWS : 0,
        // #006B3F: the dither band ink and the glider cells share this colour.
        cellColor: govuk ? [0, 107 / 255, 63 / 255] : undefined,
      });
    } catch {
      return;
    }
    canvas.classList.remove("hidden");
    if (bandRef.current) bandRef.current.hidden = true;

    return () => {
      cleanup?.();
    };
  }, [govuk]);

  return (
    <section
      className={`relative isolate overflow-hidden bg-pix-ink ${className}`}
      style={sectionStyle}
      data-glider-hero
    >
      <div className="hero-grid" aria-hidden="true" />
      <div className="pix-glider-wrap" aria-hidden="true">
        <canvas
          ref={canvasRef}
          className="hidden"
          data-glider-shader
        />
      </div>
      <div
        ref={bandRef}
        className="absolute inset-x-0 bottom-0 z-[1]"
        aria-hidden="true"
      >
        {dither && <DitherBand tone={tone} />}
      </div>
      <div className="relative z-10">{children}</div>
    </section>
  );
}
