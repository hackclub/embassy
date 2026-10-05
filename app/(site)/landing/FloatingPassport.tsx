"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";

const MAX_PULL = 26;
const RETURN_MS = 620;

export default function FloatingPassport() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    let pointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let frame = 0;
    let dragging = false;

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

    // Clear the inline style after the spring finishes, so it can't interfere with a
    // later drag's transition swap.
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
    <div ref={ref} className="hidden shrink-0 select-none sm:block">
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
