"use client";

import { useEffect, useRef } from "react";
import { drawChain, type ChainPixel } from "@/lib/pixel/chain";

const breakMs = 750;
const mendMs = 550;
// how much of the animation is spent spreading out from the pointer
const spread = 0.45;

type Fleck = ChainPixel & { awayX: number; awayY: number; drop: number; jitter: number };

function toFlecks(pixels: ChainPixel[], width: number, height: number): Fleck[] {
  return pixels.map((pixel) => {
    const angle =
      Math.atan2(pixel.y - height / 2, pixel.x - width / 2) + (Math.random() - 0.5) * 1.8;
    const distance = 6 + Math.random() * 22;
    return {
      ...pixel,
      awayX: Math.cos(angle) * distance,
      awayY: Math.sin(angle) * distance * 0.7,
      drop: 10 + Math.random() * 26,
      jitter: Math.random() * 0.25,
    };
  });
}

// falls apart while the pointer or keyboard focus is on the nearest data-chained element
export default function PixelChain() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const holder = canvas?.closest<HTMLElement>("[data-chained]");
    if (!canvas || !context || !holder) return;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let flecks: Fleck[] = [];
    let hitX = 0;
    let hitY = 0;
    let broken = 0;
    let apart = false;
    let frame = 0;
    let last = 0;

    const draw = () => {
      const { width, height } = canvas;
      const farthest = Math.hypot(width, height) || 1;
      context.clearRect(0, 0, width, height);
      for (const fleck of flecks) {
        const delay = Math.min(
          1,
          Math.hypot(fleck.x - hitX, fleck.y - hitY) / farthest + fleck.jitter,
        );
        const share = Math.min(1, Math.max(0, (broken - delay * spread) / (1 - spread)));
        if (share === 1) continue;
        const push = 1 - (1 - share) ** 2;
        context.globalAlpha = 1 - share ** 2;
        context.fillStyle = fleck.color;
        context.fillRect(
          Math.round(fleck.x + fleck.awayX * push),
          Math.round(fleck.y + fleck.awayY * push + fleck.drop * share ** 2),
          1,
          1,
        );
      }
    };

    const tick = (now: number) => {
      const elapsed = Math.min(50, now - last);
      last = now;
      broken = apart
        ? Math.min(1, broken + elapsed / breakMs)
        : Math.max(0, broken - elapsed / mendMs);
      draw();
      frame = broken === (apart ? 1 : 0) ? 0 : requestAnimationFrame(tick);
    };

    const change = (next: boolean) => {
      if (apart === next) return;
      apart = next;
      if (still.matches) {
        broken = apart ? 1 : 0;
        draw();
      } else if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };

    const onEnter = (event: PointerEvent) => {
      if (broken === 0) {
        const box = canvas.getBoundingClientRect();
        hitX = ((event.clientX - box.left) / box.width) * canvas.width;
        hitY = ((event.clientY - box.top) / box.height) * canvas.height;
      }
      change(true);
    };
    const onLeave = () => change(false);
    const onFocus = () => {
      if (!holder.matches(":focus-visible")) return;
      if (broken === 0) {
        hitX = canvas.width / 2;
        hitY = canvas.height / 2;
      }
      change(true);
    };

    const observer = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = canvas;
      if (!clientWidth || !clientHeight) return;
      const pixelSize = Math.max(2, Math.round(clientWidth / 140));
      const width = Math.ceil(clientWidth / pixelSize);
      const height = Math.ceil(clientHeight / pixelSize);
      if (width === canvas.width && height === canvas.height && flecks.length > 0) return;
      canvas.width = width;
      canvas.height = height;
      flecks = toFlecks(drawChain(width, height), width, height);
      draw();
    });
    observer.observe(canvas);
    holder.addEventListener("pointerenter", onEnter);
    holder.addEventListener("pointerleave", onLeave);
    holder.addEventListener("focus", onFocus);
    holder.addEventListener("blur", onLeave);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      holder.removeEventListener("pointerenter", onEnter);
      holder.removeEventListener("pointerleave", onLeave);
      holder.removeEventListener("focus", onFocus);
      holder.removeEventListener("blur", onLeave);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full [image-rendering:pixelated]"
    />
  );
}
