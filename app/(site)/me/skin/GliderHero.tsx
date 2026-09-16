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
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bandRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let cleanup: (() => void) | null = null;
    try {
      cleanup = initGliderShader(canvas, {
        cellSize: GLIDER_CELL_SIZE,
        speedMs: 100,
        ditherRows: DITHER_BAND_ROWS,
        cellColor: [0, 0, 0],
      });
    } catch {
      return;
    }
    canvas.classList.remove("hidden");
    if (bandRef.current) bandRef.current.hidden = true;

    return () => {
      cleanup?.();
    };
  }, []);

  return (
    <section
      className={`relative isolate overflow-hidden bg-pix-ink ${className}`}
      style={{ paddingBottom: `calc(${bandPx}px + 2.5rem)` }}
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
        <DitherBand />
      </div>
      <div className="relative z-10">{children}</div>
    </section>
  );
}
