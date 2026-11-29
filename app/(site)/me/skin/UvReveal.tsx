"use client";

import { useEffect, useRef } from "react";
import { useCursorEffectEnabled } from "@/lib/pixel/cursorEffectPreference";

export type UvInk = {
  image: string;
  size: string;
  opacity: number;
  blend?: "multiply" | "screen" | "normal";
  className?: string;
  filter?: string;
  repeat?: string;
  position?: string;
};

const easing = 0.14;

export default function UvReveal({
  inks = [],
  radius = 170,
  glow = "rgba(140, 90, 255, 0.07)",
  children,
}: {
  inks?: UvInk[];
  radius?: number;
  glow?: string;
  children?: React.ReactNode;
}) {
  const layerRef = useRef<HTMLDivElement>(null);
  const cursorEffectEnabled = useCursorEffectEnabled();

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer || !cursorEffectEnabled || !window.matchMedia("(hover: hover)").matches) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const target = { left: 0, top: 0 };
    const current = { left: 0, top: 0 };
    let frame = 0;
    let placed = false;

    const paint = () => {
      const blend = reducedMotion ? 1 : easing;
      current.left += (target.left - current.left) * blend;
      current.top += (target.top - current.top) * blend;
      layer.style.setProperty("--uvX", `${current.left}px`);
      layer.style.setProperty("--uvY", `${current.top}px`);
      const settled = Math.abs(target.left - current.left) < 0.3 && Math.abs(target.top - current.top) < 0.3;
      frame = settled ? 0 : requestAnimationFrame(paint);
    };

    const onMove = (event: PointerEvent) => {
      const bounds = layer.getBoundingClientRect();
      target.left = event.clientX - bounds.left;
      target.top = event.clientY - bounds.top;
      const inside =
        target.left >= -radius &&
        target.top >= -radius &&
        target.left <= bounds.width + radius &&
        target.top <= bounds.height + radius;
      // jump to the first position so the light doesn't fly in from the corner
      if (!placed) {
        current.left = target.left;
        current.top = target.top;
        placed = true;
      }
      layer.style.opacity = inside ? "1" : "0";
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const onLeave = () => {
      layer.style.opacity = "0";
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      if (frame) cancelAnimationFrame(frame);
      layer.style.opacity = "0";
    };
  }, [radius, cursorEffectEnabled]);

  const mask = `radial-gradient(circle ${radius}px at var(--uvX, -999px) var(--uvY, -999px), #000 0%, rgba(0, 0, 0, 0.75) 25%, rgba(0, 0, 0, 0.35) 55%, rgba(0, 0, 0, 0.1) 80%, transparent 100%)`;

  return (
    <div
      ref={layerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden opacity-0 transition-opacity duration-700 ease-out"
      style={{ maskImage: mask, WebkitMaskImage: mask }}
    >
      <div className="absolute inset-0" style={{ backgroundColor: glow }} />
      {inks.map((ink) => (
        <div
          key={ink.image}
          className={`absolute inset-0 ${ink.className ?? ""}`}
          style={{
            backgroundImage: `url("${ink.image}")`,
            backgroundSize: ink.size,
            opacity: ink.opacity,
            mixBlendMode: ink.blend ?? "normal",
            filter: ink.filter,
            backgroundRepeat: ink.repeat ?? "repeat",
            backgroundPosition: ink.position ?? "0 0",
          }}
        />
      ))}
      {children}
    </div>
  );
}
