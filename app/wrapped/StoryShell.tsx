"use client";

import { useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import Backdrop from "./Backdrop";
import { palettes, paletteStyle } from "./palettes";
import ShareButton from "./ShareButton";
import type { SlideSpec } from "./buildSlides";
import SlideView from "./slides/SlideView";
import TopBar from "./TopBar";
import type { SongIntensity } from "./wrappedSong";
import type { WrappedStats } from "./wrappedStats";

const slideDurationMs = 6500;
const tapMaxMs = 250;

const hiddenUntilFocus =
  "sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:bottom-4 focus-visible:z-40 focus-visible:rounded-full focus-visible:bg-[var(--wrappedInk)] focus-visible:px-4 focus-visible:py-2 focus-visible:text-[var(--wrappedBase)]";

function isInteractive(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("a, button") !== null;
}

export default function StoryShell({
  stats,
  slides,
  shareUrl,
  demo,
  muted,
  onToggleMute,
  onIntensity
}: {
  stats: WrappedStats;
  slides: SlideSpec[];
  shareUrl: string | null;
  demo: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onIntensity: (intensity: SongIntensity) => void;
}) {
  const reduceMotion = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [holding, setHolding] = useState(false);
  const [pausedByUser, setPausedByUser] = useState(false);
  const pressStartRef = useRef<number | null>(null);
  const elapsedRef = useRef(0);
  const fillRef = useRef<HTMLDivElement>(null);

  const lastIndex = slides.length - 1;
  const slide = slides[index] ?? slides[0];
  const isLast = index === lastIndex;
  const paused = holding || pausedByUser;

  const goNext = useCallback(() => setIndex((current) => Math.min(current + 1, lastIndex)), [lastIndex]);
  const goPrevious = useCallback(() => setIndex((current) => Math.max(current - 1, 0)), []);
  const replay = useCallback(() => setIndex(0), []);
  const togglePause = useCallback(() => setPausedByUser((current) => !current), []);

  useEffect(() => {
    if (slide) onIntensity(slide.intensity);
  }, [slide, onIntensity]);

  useEffect(() => {
    elapsedRef.current = 0;
  }, [index]);

  useEffect(() => {
    if (isLast || paused) return;
    let previous = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      // clamp so a background tab does not skip slides
      elapsedRef.current += Math.min(now - previous, 100);
      previous = now;
      const fraction = Math.min(elapsedRef.current / slideDurationMs, 1);
      if (fillRef.current) fillRef.current.style.transform = `scaleX(${fraction})`;
      if (fraction >= 1) {
        goNext();
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [index, isLast, paused, goNext]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "ArrowRight") goNext();
      else if (event.key === "ArrowLeft") goPrevious();
      else if (event.key === "p" || event.key === "P") togglePause();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [goNext, goPrevious, togglePause]);

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (isInteractive(event.target)) return;
    pressStartRef.current = Date.now();
    setHolding(true);
  }

  function onPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const startedAt = pressStartRef.current;
    pressStartRef.current = null;
    setHolding(false);
    if (startedAt === null || Date.now() - startedAt > tapMaxMs || isInteractive(event.target)) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if ((event.clientX - bounds.left) / bounds.width < 1 / 3) goPrevious();
    else goNext();
  }

  function releaseHold() {
    pressStartRef.current = null;
    setHolding(false);
  }

  if (!slide) return null;

  return (
    <div className="fixed inset-0 overflow-hidden">
      <Backdrop palette={palettes[slide.id]} slideId={slide.id} />
      <div
        className="relative mx-auto h-dvh w-full max-w-[30rem] touch-manipulation select-none transition-colors duration-700"
        style={paletteStyle(palettes[slide.id])}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={releaseHold}
        onPointerLeave={releaseHold}
        onContextMenu={(event) => event.preventDefault()}
      >
        <div className="absolute inset-x-3 top-3 z-30 flex gap-1" role="presentation">
          {slides.map((entry, position) => {
            const state = position < index ? "done" : position === index ? "active" : "todo";
            return (
              <div key={entry.id} className="h-[3px] flex-1 overflow-hidden bg-current/35">
                <div
                  key={`${entry.id}-${state}`}
                  ref={state === "active" ? fillRef : undefined}
                  className="h-full origin-left bg-current"
                  style={{ transform: `scaleX(${state === "done" || (state === "active" && isLast) ? 1 : 0})` }}
                />
              </div>
            );
          })}
        </div>
        <TopBar
          demo={demo}
          muted={muted}
          paused={pausedByUser}
          onToggleMute={onToggleMute}
          onTogglePause={togglePause}
        />
        <div aria-live="polite" className="h-full">
          <div key={slide.id} className="h-full">
            <SlideView id={slide.id} stats={stats} shareUrl={shareUrl} onReplay={replay} />
          </div>
        </div>
        {shareUrl && slide.id !== "summary" ? (
          <div className="absolute bottom-4 left-1/2 z-30 -translate-x-1/2">
            <ShareButton shareUrl={shareUrl} variant="pill" />
          </div>
        ) : null}
        {paused && !reduceMotion ? (
          <p className="pointer-events-none absolute bottom-24 left-1/2 z-30 -translate-x-1/2 rounded-full bg-[var(--wrappedInk)] px-3 py-1 text-xs font-bold text-[var(--wrappedBase)]">
            paused
          </p>
        ) : null}
        <button type="button" onClick={goPrevious} disabled={index === 0} className={`${hiddenUntilFocus} left-4`}>
          previous slide
        </button>
        <button type="button" onClick={goNext} disabled={isLast} className={`${hiddenUntilFocus} right-4`}>
          next slide
        </button>
      </div>
    </div>
  );
}
