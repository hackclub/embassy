"use client";

import { useLayoutEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";

type Position = { left: number; top: number };

const slideEasing = "cubic-bezier(0.2, 0, 0, 1)";

export default function ProjectGrid({
  children,
}: {
  children: React.ReactNode;
}) {
  const gridRef = useRef<HTMLDivElement>(null);
  const positions = useRef<Map<Element, Position> | null>(null);
  // the new project card shows and hides on the url alone, so follow it to re-measure
  useSearchParams();

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const previous = positions.current;
    const current = new Map<Element, Position>();
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    Array.from(grid.children).forEach((card, index) => {
      if (!(card instanceof HTMLElement)) return;
      const position = { left: card.offsetLeft, top: card.offsetTop };
      current.set(card, position);
      if (!previous || reduceMotion) return;

      const before = previous.get(card);
      if (!before) {
        if (card.dataset.justCreated) return;
        card.animate(
          [
            {
              opacity: 0,
              transform: "translateY(-18px) rotate(-1.5deg) scale(0.96)",
            },
            { opacity: 1, transform: "none" },
          ],
          { duration: 320, easing: slideEasing },
        );
        return;
      }

      const shiftLeft = before.left - position.left;
      const shiftTop = before.top - position.top;
      if (shiftLeft === 0 && shiftTop === 0) return;
      card.animate(
        [
          { transform: `translate(${shiftLeft}px, ${shiftTop}px)` },
          { transform: "none" },
        ],
        {
          duration: 360,
          delay: Math.min(index, 6) * 25,
          easing: slideEasing,
          fill: "backwards",
        },
      );
    });

    positions.current = current;
  });

  return (
    <div
      ref={gridRef}
      className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
    >
      {children}
    </div>
  );
}
