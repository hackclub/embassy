"use client";

interface SavedStyles {
  scrollY: number;
  htmlOverflow: string;
  htmlScrollbarGutter: string;
  bodyPosition: string;
  bodyTop: string;
  bodyWidth: string;
  bodyOverflow: string;
}

let lockCount = 0;
let saved: SavedStyles | null = null;

export function acquireScrollLock(): void {
  if (typeof document === "undefined") return;
  lockCount += 1;
  if (lockCount > 1) return;

  const html = document.documentElement;
  const body = document.body;
  saved = {
    scrollY: window.scrollY,
    htmlOverflow: html.style.overflow,
    htmlScrollbarGutter: html.style.scrollbarGutter,
    bodyPosition: body.style.position,
    bodyTop: body.style.top,
    bodyWidth: body.style.width,
    bodyOverflow: body.style.overflow,
  };

  // Reserve the scrollbar gutter before the overflow goes away, or every
  // overlay open shifts the page sideways by the scrollbar's width.
  html.style.scrollbarGutter = "stable";
  html.style.overflow = "hidden";
  body.style.overflow = "hidden";
  body.style.position = "fixed";
  body.style.top = `-${saved.scrollY}px`;
  body.style.width = "100%";
}

export function releaseScrollLock(): void {
  if (typeof document === "undefined") return;
  if (lockCount === 0) return;
  lockCount -= 1;
  if (lockCount > 0) return;

  const prev = saved;
  saved = null;
  if (!prev) return;

  const html = document.documentElement;
  const body = document.body;
  html.style.overflow = prev.htmlOverflow;
  html.style.scrollbarGutter = prev.htmlScrollbarGutter;
  body.style.overflow = prev.bodyOverflow;
  body.style.position = prev.bodyPosition;
  body.style.top = prev.bodyTop;
  body.style.width = prev.bodyWidth;
  window.scrollTo(0, prev.scrollY);
}

export function isBodyScrollLocked(): boolean {
  return lockCount > 0;
}