"use client";

import { useEffect, useRef } from "react";
import { createChainScene, type ChainScene, type Point } from "@/lib/pixel/chainScene";

const stepMs = 1000 / 60;

export default function PixelChain() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const holder = canvas?.parentElement;
    if (!canvas || !context || !holder) return;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let scene: ChainScene | null = null;
    let picture: ImageData | null = null;
    let pointer: Point | null = null;
    let frame = 0;
    let last = 0;

    const draw = () => {
      if (!scene || !picture) return;
      scene.paint(new Uint32Array(picture.data.buffer));
      context.putImageData(picture, 0, 0);
    };

    const tick = (now: number) => {
      frame = 0;
      if (!scene) return;
      // after a slow frame, skip ahead instead of trying to catch up
      if (now - last > stepMs * 4) last = now - stepMs;
      while (now - last >= stepMs) {
        scene.step(pointer);
        last += stepMs;
      }
      draw();
      if (!scene.isResting()) frame = requestAnimationFrame(tick);
    };

    const onMove = (event: PointerEvent) => {
      if (still.matches || !scene) return;
      const box = canvas.getBoundingClientRect();
      const next = {
        x: ((event.clientX - box.left) / box.width) * canvas.width,
        y: ((event.clientY - box.top) / box.height) * canvas.height,
      };
      const touched = scene.touch(pointer ?? next, next);
      pointer = next;
      if (touched && !frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };
    const onLeave = () => {
      pointer = null;
    };

    const observer = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = canvas;
      if (!clientWidth || !clientHeight) return;
      const pixelSize = Math.max(2, Math.round(clientWidth / 140));
      const width = Math.ceil(clientWidth / pixelSize);
      const height = Math.ceil(clientHeight / pixelSize);
      if (scene && width === canvas.width && height === canvas.height) return;
      canvas.width = width;
      canvas.height = height;
      picture = context.createImageData(width, height);
      scene = createChainScene(width, height);
      draw();
    });
    observer.observe(canvas);
    holder.addEventListener("pointerdown", onMove);
    holder.addEventListener("pointermove", onMove);
    holder.addEventListener("pointerleave", onLeave);
    holder.addEventListener("pointercancel", onLeave);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      holder.removeEventListener("pointerdown", onMove);
      holder.removeEventListener("pointermove", onMove);
      holder.removeEventListener("pointerleave", onLeave);
      holder.removeEventListener("pointercancel", onLeave);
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
