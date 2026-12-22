"use client";

import { useEffect, useRef } from "react";
import { drawChain, type ChainPixel } from "@/lib/pixel/chain";

const stepMs = 1000 / 60;
const gravity = 0.11;
const bounce = 0.45;
const looseSteps = 70;

type Point = { x: number; y: number };

type Fleck = ChainPixel & {
  homeX: number;
  homeY: number;
  speedX: number;
  speedY: number;
  // makes the edge of a hole ragged instead of a clean circle
  grip: number;
  patience: number;
  state: "home" | "loose" | "returning";
};

function toFleck(pixel: ChainPixel): Fleck {
  return {
    ...pixel,
    homeX: pixel.x,
    homeY: pixel.y,
    speedX: 0,
    speedY: 0,
    grip: 0.65 + Math.random() * 0.35,
    patience: 0,
    state: "home",
  };
}

// a fast mouse skips pixels, so measure from the line it travelled along
function distanceToPath(x: number, y: number, from: Point, to: Point): number {
  const pathX = to.x - from.x;
  const pathY = to.y - from.y;
  const lengthSquared = pathX ** 2 + pathY ** 2;
  const share = lengthSquared
    ? Math.min(1, Math.max(0, ((x - from.x) * pathX + (y - from.y) * pathY) / lengthSquared))
    : 0;
  return Math.hypot(x - from.x - pathX * share, y - from.y - pathY * share);
}

function knockLoose(fleck: Fleck, from: Point, to: Point) {
  const angle =
    Math.atan2(fleck.homeY - to.y, fleck.homeX - to.x) + (Math.random() - 0.5) * 1.2;
  const push = 0.3 + Math.random() * 0.9;
  const drag = 0.05 + Math.random() * 0.12;
  const limit = (speed: number) => Math.max(-2.5, Math.min(2.5, speed));
  fleck.speedX = Math.cos(angle) * push + limit((to.x - from.x) * drag);
  fleck.speedY = Math.sin(angle) * push + limit((to.y - from.y) * drag) - 0.4;
  fleck.patience = looseSteps + Math.random() * 50;
  fleck.state = "loose";
}

function fall(fleck: Fleck, width: number, height: number) {
  fleck.speedY += gravity;
  fleck.x += fleck.speedX;
  fleck.y += fleck.speedY;
  if (fleck.x < 0 || fleck.x > width - 1) {
    fleck.x = Math.max(0, Math.min(width - 1, fleck.x));
    fleck.speedX *= -bounce;
  }
  if (fleck.y > height - 1) {
    fleck.y = height - 1;
    fleck.speedY = fleck.speedY > 0.5 ? fleck.speedY * -bounce : 0;
    fleck.speedX *= 0.8;
  }
}

function flyHome(fleck: Fleck) {
  const pull = 0.015 + fleck.grip * 0.03;
  fleck.speedX = (fleck.speedX + (fleck.homeX - fleck.x) * pull) * 0.78;
  fleck.speedY = (fleck.speedY + (fleck.homeY - fleck.y) * pull) * 0.78;
  fleck.x += fleck.speedX;
  fleck.y += fleck.speedY;
  if (Math.hypot(fleck.homeX - fleck.x, fleck.homeY - fleck.y) < 0.4) {
    fleck.x = fleck.homeX;
    fleck.y = fleck.homeY;
    fleck.state = "home";
  }
}

export default function PixelChain() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const holder = canvas?.parentElement;
    if (!canvas || !context || !holder) return;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let flecks: Fleck[] = [];
    let pointer: Point | null = null;
    let reach = 0;
    let frame = 0;
    let last = 0;

    const draw = () => {
      context.clearRect(0, 0, canvas.width, canvas.height);
      for (const layer of ["home", "moving"]) {
        for (const fleck of flecks) {
          if ((fleck.state === "home") !== (layer === "home")) continue;
          context.fillStyle = fleck.color;
          context.fillRect(Math.round(fleck.x), Math.round(fleck.y), 1, 1);
        }
      }
    };

    const step = () => {
      for (const fleck of flecks) {
        if (fleck.state === "home") continue;
        if (fleck.state === "returning") {
          flyHome(fleck);
          continue;
        }
        fall(fleck, canvas.width, canvas.height);
        const held =
          pointer !== null &&
          Math.hypot(fleck.homeX - pointer.x, fleck.homeY - pointer.y) < reach * 1.3;
        if (!held) fleck.patience -= 1;
        if (fleck.patience <= 0) fleck.state = "returning";
      }
    };

    const tick = (now: number) => {
      // after a slow frame, skip ahead instead of trying to catch up
      if (now - last > stepMs * 4) last = now - stepMs;
      while (now - last >= stepMs) {
        step();
        last += stepMs;
      }
      draw();
      const busy = flecks.some((fleck) => fleck.state !== "home");
      frame = busy ? requestAnimationFrame(tick) : 0;
    };

    const onMove = (event: PointerEvent) => {
      if (still.matches) return;
      const box = canvas.getBoundingClientRect();
      const next = {
        x: ((event.clientX - box.left) / box.width) * canvas.width,
        y: ((event.clientY - box.top) / box.height) * canvas.height,
      };
      const from = pointer ?? next;
      pointer = next;
      let hit = false;
      for (const fleck of flecks) {
        if (fleck.state !== "home") continue;
        if (distanceToPath(fleck.x, fleck.y, from, next) > reach * fleck.grip) continue;
        knockLoose(fleck, from, next);
        hit = true;
      }
      if (hit && !frame) {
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
      if (width === canvas.width && height === canvas.height && flecks.length > 0) return;
      canvas.width = width;
      canvas.height = height;
      reach = Math.max(8, Math.min(width, height) * 0.15);
      flecks = drawChain(width, height).map(toFleck);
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
