"use client";

import { useRef, useState } from "react";
import type { CSSProperties, PointerEvent, ReactNode } from "react";

const MAX_PULL = 72;
const SNAP_BACK_MS = 350;

export default function DraggableSwag({
  style,
  children,
}: {
  style: CSSProperties;
  children: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const grab = useRef<{ x: number; y: number } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [pull, setPull] = useState<{ x: number; y: number } | null>(null);
  const [snapping, setSnapping] = useState(false);

  const onPointerDown = (e: PointerEvent<HTMLSpanElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    window.clearTimeout(timer.current);
    ref.current?.setPointerCapture(e.pointerId);
    grab.current = { x: e.clientX, y: e.clientY };
    setSnapping(false);
    setPull({ x: 0, y: 0 });
  };

  const onPointerMove = (e: PointerEvent<HTMLSpanElement>) => {
    if (!grab.current) return;
    let dx = e.clientX - grab.current.x;
    let dy = e.clientY - grab.current.y;
    const len = Math.hypot(dx, dy);
    if (len > MAX_PULL) {
      dx = (dx / len) * MAX_PULL;
      dy = (dy / len) * MAX_PULL;
    }
    setPull({ x: dx, y: dy });
  };

  const release = () => {
    if (!grab.current) return;
    grab.current = null;
    setPull(null);
    setSnapping(true);
    timer.current = window.setTimeout(() => setSnapping(false), SNAP_BACK_MS);
  };

  return (
    <span
      ref={ref}
      className={`embassy-item${pull ? " is-drag" : ""}`}
      style={{
        ...style,
        ...(pull || snapping
          ? {
              animation: "none",
              transition: snapping
                ? `transform ${SNAP_BACK_MS}ms cubic-bezier(0.2, 0.9, 0.3, 1.2)`
                : "none",
              transform: pull
                ? `translate(calc(var(--nudge-x, 0px) + ${pull.x}px), calc(var(--nudge-y, 0px) + ${pull.y}px)) rotate(var(--tilt, 0deg))`
                : undefined,
            }
          : null),
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={release}
      onPointerCancel={release}
      onDragStart={(e) => e.preventDefault()}
    >
      {children}
    </span>
  );
}
