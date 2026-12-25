"use client";

import { useEffect, useRef } from "react";
import { onThemeChange } from "@/components/theme/ThemeToggle";
import { inkOf } from "@/lib/pixel/inkOf";
import {
  artPixel,
  atlasCell,
  silhouetteSpots,
  tileHeight,
  tileWidth,
} from "@/lib/pixel/silhouetteSpots";

const calmAlpha = 0.17;
const reach = 17;
const holdMs = 350;

type Pixel = { x: number; y: number; alpha: number };

type Fleck = Pixel & {
  awayX: number;
  awayY: number;
  shiftX: number;
  shiftY: number;
  speedX: number;
  speedY: number;
  pull: number;
};

type Silhouette = {
  left: number;
  top: number;
  row: number;
  column: number;
  flecks: Fleck[] | null;
  brightness: number;
  touchedAt: number;
};

type Box = { left: number; top: number; right: number; bottom: number };

const emptyBox: Box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };

function readPixels(atlas: HTMLImageElement): Map<string, Pixel[]> {
  const canvas = document.createElement("canvas");
  canvas.width = atlas.naturalWidth;
  canvas.height = atlas.naturalHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const cells = new Map<string, Pixel[]>();
  if (!context) return cells;
  context.drawImage(atlas, 0, 0);
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = (data[(y * width + x) * 4 + 3] ?? 0) / 255;
      if (alpha < 0.1) continue;
      const key = `${Math.floor(y / atlasCell)}-${Math.floor(x / atlasCell)}`;
      const pixels = cells.get(key) ?? [];
      pixels.push({ x: x % atlasCell, y: y % atlasCell, alpha });
      cells.set(key, pixels);
    }
  }
  return cells;
}

function breakApart(pixels: Pixel[]): Fleck[] {
  const middle = atlasCell / 2;
  return pixels.map((pixel) => {
    const angle =
      Math.atan2(pixel.y - middle, pixel.x - middle) + (Math.random() - 0.5) * 1.6;
    const distance = 5 + Math.random() * 20;
    return {
      ...pixel,
      awayX: Math.cos(angle) * distance,
      awayY: Math.sin(angle) * distance,
      shiftX: 0,
      shiftY: 0,
      speedX: 0,
      speedY: 0,
      pull: 0.02 + Math.random() * 0.04,
    };
  });
}

function layOut(width: number, height: number): Silhouette[] {
  const silhouettes: Silhouette[] = [];
  for (let tileTop = -tileHeight; tileTop < height + tileHeight; tileTop += tileHeight) {
    for (let tileLeft = -tileWidth; tileLeft < width + tileWidth; tileLeft += tileWidth) {
      for (const [x, y, row, column] of silhouetteSpots) {
        const left = tileLeft + x - atlasCell / 2;
        const top = tileTop + y - atlasCell / 2;
        if (left > width || top > height || left < -atlasCell || top < -atlasCell) continue;
        silhouettes.push({
          left,
          top,
          row,
          column,
          flecks: null,
          brightness: 0,
          touchedAt: -Infinity,
        });
      }
    }
  }
  return silhouettes;
}

// moves one silhouette a step on and says whether it is still busy
function step(silhouette: Silhouette, now: number): boolean {
  if (!silhouette.flecks) return false;
  const apart = now - silhouette.touchedAt < holdMs;
  silhouette.brightness += ((apart ? 1 : 0) - silhouette.brightness) * 0.08;
  let restless = apart || silhouette.brightness > 0.02;
  for (const fleck of silhouette.flecks) {
    fleck.speedX = (fleck.speedX + ((apart ? fleck.awayX : 0) - fleck.shiftX) * fleck.pull) * 0.8;
    fleck.speedY = (fleck.speedY + ((apart ? fleck.awayY : 0) - fleck.shiftY) * fleck.pull) * 0.8;
    fleck.shiftX += fleck.speedX;
    fleck.shiftY += fleck.speedY;
    if (Math.abs(fleck.shiftX) + Math.abs(fleck.shiftY) > 0.5) restless = true;
  }
  if (!restless) {
    silhouette.flecks = null;
    silhouette.brightness = 0;
  }
  return restless;
}

function joinBoxes(a: Box, b: Box): Box {
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}

// covers where these silhouettes rest and where their flecks are now, cut off at the canvas
function boxAround(silhouettes: Silhouette[], width: number, height: number): Box {
  let { left, top, right, bottom } = emptyBox;
  for (const silhouette of silhouettes) {
    left = Math.min(left, silhouette.left);
    top = Math.min(top, silhouette.top);
    right = Math.max(right, silhouette.left + atlasCell);
    bottom = Math.max(bottom, silhouette.top + atlasCell);
    for (const fleck of silhouette.flecks ?? []) {
      const x = Math.round(silhouette.left + fleck.x + fleck.shiftX);
      const y = Math.round(silhouette.top + fleck.y + fleck.shiftY);
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + 1);
      bottom = Math.max(bottom, y + 1);
    }
  }
  return {
    left: Math.max(left, 0),
    top: Math.max(top, 0),
    right: Math.min(right, width),
    bottom: Math.min(bottom, height),
  };
}

// lays one dot of ink over what is there; in these little-endian words alpha is the top byte
function blend(
  target: Uint32Array,
  width: number,
  x: number,
  y: number,
  alpha: number,
  ink: number,
) {
  const index = y * width + x;
  if (x < 0 || x >= width || index < 0 || index >= target.length) return;
  const under = (target[index] ?? 0) >>> 24;
  const over = Math.round(alpha * 255);
  target[index] = ((under + over - Math.round((under * over) / 255)) << 24) | ink;
}

export default function PixelSilhouettes() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const atlas = new Image();
    let cells = new Map<string, Pixel[]>();
    let silhouettes: Silhouette[] = [];
    let pointer: { x: number; y: number } | null = null;
    let frame = 0;
    let lastDraw = 0;
    let image = context.createImageData(1, 1);
    let shown = new Uint32Array(image.data.buffer);
    // only the silhouettes at rest, so that they are not drawn again every frame
    let resting = new Uint32Array(shown.length);
    let lastBox = emptyBox;
    let ink = 0;

    const drawResting = () => {
      resting.fill(0);
      for (const { left, top, row, column, flecks } of silhouettes) {
        if (flecks) continue;
        for (const pixel of cells.get(`${row}-${column}`) ?? []) {
          blend(resting, image.width, left + pixel.x, top + pixel.y, pixel.alpha * calmAlpha, ink);
        }
      }
    };

    const draw = () => {
      const apart = silhouettes.filter((silhouette) => silhouette.flecks);
      const box = boxAround(apart, image.width, image.height);
      // what the last frame covered has to be wiped too
      const dirty = joinBoxes(lastBox, box);
      lastBox = box;
      if (dirty.left >= dirty.right || dirty.top >= dirty.bottom) return;
      for (let y = dirty.top; y < dirty.bottom; y++) {
        const start = y * image.width;
        shown.set(resting.subarray(start + dirty.left, start + dirty.right), start + dirty.left);
      }
      for (const { left, top, flecks, brightness } of apart) {
        const strength = calmAlpha + (1 - calmAlpha) * brightness;
        for (const fleck of flecks ?? []) {
          blend(
            shown,
            image.width,
            Math.round(left + fleck.x + fleck.shiftX),
            Math.round(top + fleck.y + fleck.shiftY),
            fleck.alpha * strength,
            ink,
          );
        }
      }
      context.putImageData(
        image,
        0,
        0,
        dirty.left,
        dirty.top,
        dirty.right - dirty.left,
        dirty.bottom - dirty.top,
      );
    };

    const tick = (now: number) => {
      frame = 0;
      // keep the same pace on fast screens
      if (now - lastDraw < 14) {
        frame = requestAnimationFrame(tick);
        return;
      }
      lastDraw = now;
      let busy = false;
      let changed = false;
      for (const silhouette of silhouettes) {
        const wasApart = silhouette.flecks !== null;
        if (pointer) {
          const distance = Math.hypot(
            silhouette.left + atlasCell / 2 - pointer.x,
            silhouette.top + atlasCell / 2 - pointer.y,
          );
          if (distance < reach) {
            silhouette.touchedAt = now;
            silhouette.flecks ??= breakApart(
              cells.get(`${silhouette.row}-${silhouette.column}`) ?? [],
            );
          }
        }
        if (step(silhouette, now)) busy = true;
        if (wasApart !== (silhouette.flecks !== null)) changed = true;
      }
      if (changed) drawResting();
      draw();
      if (busy) frame = requestAnimationFrame(tick);
    };

    const wake = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };

    const resize = () => {
      canvas.width = Math.ceil(window.innerWidth / artPixel);
      canvas.height = Math.ceil(window.innerHeight / artPixel);
      canvas.style.width = `${canvas.width * artPixel}px`;
      canvas.style.height = `${canvas.height * artPixel}px`;
      silhouettes = layOut(canvas.width, canvas.height);
      // an image cannot be zero wide, even when the window is
      image = context.createImageData(canvas.width || 1, canvas.height || 1);
      shown = new Uint32Array(image.data.buffer);
      resting = new Uint32Array(shown.length);
      ink = inkOf(canvas);
      drawResting();
      shown.set(resting);
      context.putImageData(image, 0, 0);
      lastBox = emptyBox;
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || still.matches) return;
      pointer = { x: event.clientX / artPixel, y: event.clientY / artPixel };
      const near = silhouettes.some(
        ({ left, top, flecks }) =>
          flecks !== null ||
          Math.hypot(left + atlasCell / 2 - event.clientX / artPixel, top + atlasCell / 2 - event.clientY / artPixel) < reach,
      );
      if (near) wake();
    };
    const onLeave = () => {
      pointer = null;
    };

    let leaveTheme = () => {};
    atlas.onload = () => {
      cells = readPixels(atlas);
      resize();
      leaveTheme = onThemeChange(() => {
        if (inkOf(canvas) !== ink) resize();
      });
      window.addEventListener("resize", resize);
      window.addEventListener("pointermove", onMove, { passive: true });
      document.documentElement.addEventListener("pointerleave", onLeave);
    };
    atlas.src = "/silhouetteAtlas.webp";

    return () => {
      atlas.onload = null;
      leaveTheme();
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return (
    // the clip keeps the fixed canvas inside this page's section
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 [clip-path:inset(0)]">
      <canvas
        ref={canvasRef}
        className="fixed top-0 left-0 max-w-none text-(--silhouette) opacity-[0.24] [image-rendering:pixelated] dark:opacity-[0.32]"
      />
    </div>
  );
}
