"use client";

/**
 * Reference-counted body scroll lock.
 *
 * Several independent callers hold this at once (the discovery modal, a project
 * dialog, the new-project dialog, the mobile menu), and each one used to
 * snapshot and restore `document.body.style` on its own. That corrupts the page
 * two ways:
 *
 *  1. A second lock snapshots `window.scrollY` while the body is already
 *     `position: fixed`, so it reads 0. On close it calls `scrollTo(0, 0)` and
 *     throws the maker to the top of the page.
 *  2. Each lock restores the styles it snapshotted, which are the *previous*
 *     lock's mutations rather than the page's originals, so unlock is a no-op
 *     at best and leaves a stuck `position: fixed` at worst.
 *
 * So the original styles and the scroll offset are captured exactly once, on the
 * 0 -> 1 transition, and restored exactly once, on 1 -> 0. Locks taken while
 * already locked become reference-count entries only.
 *
 * State lives here rather than in the hook so non-hook callers (the header's
 * mobile menu, which writes body styles directly) can ask whether a modal
 * currently owns the lock instead of stomping it.
 */

interface SavedStyles {
  scrollY: number;
  htmlOverflow: string;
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
  if (lockCount > 1) return; // already locked; this is a nested reference

  const html = document.documentElement;
  const body = document.body;
  saved = {
    scrollY: window.scrollY,
    htmlOverflow: html.style.overflow,
    bodyPosition: body.style.position,
    bodyTop: body.style.top,
    bodyWidth: body.style.width,
    bodyOverflow: body.style.overflow,
  };

  html.style.overflow = "hidden";
  body.style.overflow = "hidden";
  body.style.position = "fixed";
  // Pin to where the user actually was, before the body stopped tracking scroll.
  body.style.top = `-${saved.scrollY}px`;
  body.style.width = "100%";
}

export function releaseScrollLock(): void {
  if (typeof document === "undefined") return;
  if (lockCount === 0) return; // unbalanced release; nothing to undo
  lockCount -= 1;
  if (lockCount > 0) return; // another holder still wants the page locked

  const prev = saved;
  saved = null;
  if (!prev) return;

  const html = document.documentElement;
  const body = document.body;
  html.style.overflow = prev.htmlOverflow;
  body.style.overflow = prev.bodyOverflow;
  body.style.position = prev.bodyPosition;
  body.style.top = prev.bodyTop;
  body.style.width = prev.bodyWidth;
  // Styles are already restored above (which unpins the body); only now is
  // scrollTo meaningful. Calling it while the body is still position:fixed is a
  // no-op, which is the bug this used to have.
  window.scrollTo(0, prev.scrollY);
}

/** True while any caller holds the lock. */
export function isBodyScrollLocked(): boolean {
  return lockCount > 0;
}