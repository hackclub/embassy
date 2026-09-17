"use client";

import { useEffect, useRef } from "react";
import { initPixelTrail } from "@/lib/pixel/pixelTrail";

export default function PixelTrail() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const desktop = window.matchMedia("(min-width: 768px)");
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let trail: ReturnType<typeof initPixelTrail> | null = null;
    let overCard = false;

    function baseColor() {
      const hero = document.querySelector("[data-glider-hero]");
      if (!hero) return "#ffee00";
      const rect = hero.getBoundingClientRect();
      return rect.bottom >= window.innerHeight * 0.5 ? "#000000" : "#ffee00";
    }

    function currentColor() {
      if (overCard) return "#ffee00";
      return baseColor();
    }

    function updateColor() {
      trail?.setColor(currentColor());
    }

    function onPointerOver(e: PointerEvent) {
      const t = e.target;
      const over =
        t instanceof Element &&
        Boolean(t.closest(".pix-card, .pix-artifact"));
      if (over === overCard) return;
      overCard = over;
      trail?.setColor(currentColor());
    }

    function sync() {
      const wanted = desktop.matches && !reducedMotion.matches;
      if (wanted && !trail) {
        trail = initPixelTrail(container!, {
          gridSize: 85,
          trailSize: 0.05,
          maxAge: 220,
          interpolate: 3,
          color: currentColor(),
        });
      } else if (!wanted && trail) {
        trail.destroy();
        trail = null;
      }
    }

    sync();
    desktop.addEventListener("change", sync);
    reducedMotion.addEventListener("change", sync);
    window.addEventListener("scroll", updateColor, { passive: true });
    window.addEventListener("resize", updateColor, { passive: true });
    window.addEventListener("pointerover", onPointerOver, { passive: true });

    return () => {
      trail?.destroy();
      trail = null;
      desktop.removeEventListener("change", sync);
      reducedMotion.removeEventListener("change", sync);
      window.removeEventListener("scroll", updateColor);
      window.removeEventListener("resize", updateColor);
      window.removeEventListener("pointerover", onPointerOver);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 14,
        pointerEvents: "none",
        overflow: "hidden",
      }}
    />
  );
}
