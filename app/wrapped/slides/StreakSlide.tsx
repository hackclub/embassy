"use client";

import { motion, useReducedMotion } from "motion/react";
import GiantNumber from "../GiantNumber";
import Shape from "../Shape";
import SlideFrame from "../SlideFrame";
import Words from "../Words";
import { formatCount, range } from "../wrappedFormat";
import type { SlideProps } from "./slideProps";

const maxSquares = 28;

export default function StreakSlide({ stats }: SlideProps) {
  const reduceMotion = useReducedMotion();
  const streak = stats.longestStreak;
  const squareCount = Math.min(streak, maxSquares);
  return (
    <SlideFrame>
      <Shape
        pulse
        className="-right-16 top-[16%] size-52"
        shapeClassName="rounded-full bg-[var(--wrappedAccent)]"
      />
      <p className="text-xl font-bold">
        <Words text="your longest streak" />
      </p>
      <GiantNumber value={streak} />
      <p className="wrapped-display text-6xl leading-[0.85]">
        <span className="block">
          <Words text="days" delay={0.6} />
        </span>
        <span className="block">
          <Words text="in a row" delay={0.72} />
        </span>
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5" aria-hidden="true">
        {range(squareCount).map((position) => (
          <motion.span
            key={position}
            className="size-8 bg-current"
            initial={reduceMotion ? { opacity: 0 } : { scale: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={
              reduceMotion
                ? { duration: 0.3 }
                : { type: "spring", stiffness: 420, damping: 20, delay: 0.8 + position * (1.8 / squareCount) }
            }
          />
        ))}
        {streak > maxSquares ? (
          <span className="wrapped-display grid h-8 place-items-center px-1 text-3xl">
            +{formatCount(streak - maxSquares)}
          </span>
        ) : null}
      </div>
      <p className="text-xl font-bold leading-tight">no day off. just you and the keyboard.</p>
    </SlideFrame>
  );
}
