"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { onThemeChange } from "@/components/theme/ThemeToggle";
import { inkOf } from "@/lib/pixel/inkOf";
import pixel from "@/app/components/pixel/pixel.module.css";
import LeaderboardAvatar from "./LeaderboardAvatar";
import {
  ART,
  PICTURE_ROOM,
  inked,
  layOutSkyline,
  type Maker,
  type Skyline as Layout,
} from "./skylineLayout";

const GROW_STEPS = 8;
const GROW_MS = 500;

function paint(
  canvas: HTMLCanvasElement,
  layout: Layout,
  grown: number,
  pointed: number | null,
) {
  const context = canvas.getContext("2d");
  if (!context) return;
  // one canvas pixel is one art pixel, the css scales it up unsmoothed
  canvas.width = Math.floor(layout.width / ART);
  canvas.height = layout.height / ART;
  const ink = inkOf(canvas);
  context.fillStyle = `rgb(${ink & 255} ${(ink >> 8) & 255} ${ink >> 16})`;
  const ground = canvas.height - 1;
  layout.shown.forEach((maker, i) => {
    const lit = maker.you || i === pointed;
    const height = Math.round(layout.heights[i]! * grown);
    const left = (i * layout.step) / ART;
    context.globalAlpha = lit ? 1 : 0.56;
    for (let up = 0; up < height; up++) {
      for (let across = 0; across < layout.column / ART; across++) {
        if (inked(across, up, height, lit)) {
          context.fillRect(left + across, ground - 1 - up, 1, 1);
        }
      }
    }
  });
  context.globalAlpha = 0.22;
  for (let x = 0; x < canvas.width; x += 2) {
    context.fillRect(x, ground, 1, 1);
  }
}

// every live streak as a thin column; the lists under it say the same in words
export default function Skyline({
  makers,
  children,
}: {
  makers: Maker[];
  // the top three, standing in the upper right corner
  children: ReactNode;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const cornerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [pointed, setPointed] = useState<number | null>(null);
  const [grown, setGrown] = useState(0);
  const [theme, setTheme] = useState(0);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    let width = 0;
    const observer = new ResizeObserver(() => {
      // the height is ours to set, so only a new width lays out again
      if (box.clientWidth === width) return;
      width = box.clientWidth;
      const corner = cornerRef.current;
      setPointed(null);
      setLayout(
        layOutSkyline(makers, width, {
          width: corner?.offsetWidth ?? 0,
          height: corner?.offsetHeight ?? 0,
        }),
      );
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [makers]);

  useEffect(() => onThemeChange(() => setTheme((turn) => turn + 1)), []);

  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let step = 0;
    const timer = setInterval(
      () => {
        step = still ? GROW_STEPS : step + 1;
        setGrown(step);
        if (step >= GROW_STEPS) clearInterval(timer);
      },
      still ? 0 : GROW_MS / GROW_STEPS,
    );
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas && layout) paint(canvas, layout, grown / GROW_STEPS, pointed);
  }, [layout, grown, pointed, theme]);

  // a finger leaves its column lit until it touches somewhere else
  useEffect(() => {
    const away = (event: PointerEvent) => {
      if (event.target !== canvasRef.current) setPointed(null);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, []);

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!layout) return;
    const i = Math.floor(event.nativeEvent.offsetX / layout.step);
    setPointed(i >= 0 && i < layout.shown.length ? i : null);
  };

  const above = (i: number, boxWidth: number, room: number) => ({
    left: Math.max(
      0,
      Math.min(
        layout!.width - boxWidth,
        i * layout!.step + layout!.column / 2 - boxWidth / 2,
      ),
    ),
    top: Math.max(0, layout!.height - layout!.heights[i]! * ART - room),
  });

  const you = layout?.shown.findIndex((maker) => maker.you) ?? -1;
  const picked = pointed === null ? null : layout?.shown[pointed];

  return (
    <div
      ref={boxRef}
      className="relative min-h-[204px] sm:min-h-[236px]"
      style={{ height: layout?.height }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        onPointerDown={point}
        onPointerMove={point}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") setPointed(null);
        }}
        className="absolute bottom-0 left-0 touch-pan-y text-(--silhouette) [image-rendering:pixelated]"
        style={
          layout
            ? {
                width: Math.floor(layout.width / ART) * ART,
                height: layout.height,
              }
            : { width: 0, height: 0 }
        }
      />
      {layout && you >= 0 && picked == null && grown >= GROW_STEPS && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute flex"
          style={above(you, 26, PICTURE_ROOM)}
        >
          <LeaderboardAvatar
            key={layout.shown[you]!.src}
            name="You"
            src={layout.shown[you]!.src}
            sizeClass="size-[26px]"
          />
        </span>
      )}
      <div ref={cornerRef} className="absolute right-0 top-0">
        {children}
      </div>
      {layout && picked && (
        <div
          aria-hidden="true"
          className={`${pixel.stepSmall} pointer-events-none absolute z-10 flex w-32 flex-col items-center bg-[color-mix(in_srgb,var(--silhouette)_8%,var(--panel))] px-2 py-1.5`}
          style={above(pointed!, 128, picked.face ? 84 : 58)}
        >
          {picked.face && (
            <LeaderboardAvatar
              key={picked.src}
              name={picked.name ?? ""}
              src={picked.src}
              sizeClass="size-[26px]"
            />
          )}
          {picked.name && (
            <span className="mt-1 w-full truncate text-center text-xs font-semibold">
              {picked.name}
            </span>
          )}
          {!picked.face && (
            <span className="font-departure text-[11px] leading-4">
              place {picked.place}
            </span>
          )}
          <span className="font-departure text-[11px] leading-4">
            {picked.current} {picked.current === 1 ? "day" : "days"}
          </span>
        </div>
      )}
    </div>
  );
}
