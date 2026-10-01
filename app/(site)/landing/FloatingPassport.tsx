"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";

/**
 * The hero passport, with a slow ambient float that you can also nudge.
 *
 * Two transform channels are in play, which is what keeps this composable:
 *   - CSS `translate` / `rotate` drive the idle float (see .landing-float)
 *   - inline `transform` on this element carries the drag offset
 * `translate` and `transform` are separate properties, so the browser applies
 * them in sequence instead of one overwriting the other — the float keeps
 * running underneath the drag rather than being cancelled by it.
 *
 * The drag is deliberately capped (MAX_PULL) and springs back with a
 * decelerating ease, so it reads as a physical object on a light elastic
 * tether rather than as something the cursor is steering. It never drags far
 * enough to leave its column or overlap the copy.
 */
const MAX_PULL = 26; // px — the hard cap in either direction
const RETURN_MS = 620; // spring-back duration

export default function FloatingPassport() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    // Honour the OS setting: a drag-and-return is motion, so reduced-motion
    // users get a still image that tracks the pointer without any spring.
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    let pointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let frame = 0;
    let dragging = false;

    // Latest drag offset, written by the pointer handlers and read by the
    // rAF loop. Kept in a local rather than state so a move never triggers a
    // React render — this updates every frame during a drag.
    let current = { x: 0, y: 0 };

    const clamp = (v: number) =>
      Math.max(-MAX_PULL, Math.min(MAX_PULL, v));

    function paint() {
      frame = 0;
      const { x, y } = current;
      if (x === 0 && y === 0) {
        el!.style.transform = "";
        return;
      }
      el!.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(paint);
    }

    function onPointerDown(e: PointerEvent) {
      // Ignore secondary buttons; a right-click should not drag the art.
      if (e.button !== 0) return;
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      dragging = true;
      el!.setPointerCapture?.(e.pointerId);
      // Clear the inline transform's transition for the duration of the drag,
      // so the art tracks the pointer 1:1 instead of lagging behind it.
      el!.style.transition = "none";
    }

    function onPointerMove(e: PointerEvent) {
      if (!dragging || e.pointerId !== pointerId) return;
      current = {
        x: clamp(e.clientX - startX),
        y: clamp(e.clientY - startY),
      };
      schedule();
    }

    function release(e: PointerEvent) {
      if (!dragging || e.pointerId !== pointerId) return;
      dragging = false;
      pointerId = null;
      el!.releasePointerCapture?.(e.pointerId);
      // Back to the resting offset, with the spring easing on the way.
      el!.style.transition = reduced
        ? "none"
        : `transform ${RETURN_MS}ms cubic-bezier(0.16, 1, 0.3, 1)`;
      current = { x: 0, y: 0 };
      if (reduced) {
        // No spring for reduced motion: land immediately.
        paint();
        el!.style.transition = "";
        return;
      }
      schedule();
    }

    // Re-apply the resting transform after the spring finishes, so the inline
    // style doesn't linger and interfere with a later drag's transition swap.
    function onTransitionEnd(e: TransitionEvent) {
      if (e.propertyName !== "transform" || dragging) return;
      el!.style.transition = "";
      el!.style.transform = "";
    }

    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
    el.addEventListener("transitionend", onTransitionEnd);

    return () => {
      if (frame) cancelAnimationFrame(frame);
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", release);
      el.removeEventListener("pointercancel", release);
      el.removeEventListener("transitionend", onTransitionEnd);
    };
  }, []);

  return (
    <div ref={ref} className="landing-float hidden shrink-0 select-none sm:block">
      <Image
        src="/embassy-passport.png"
        alt="A pixel-art Hack Club Passport"
        width={550}
        height={590}
        priority
        draggable={false}
        className="h-auto w-[220px] touch-none lg:w-[260px]"
      />
    </div>
  );
}
