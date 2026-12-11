"use client";

import { motion, useReducedMotion } from "motion/react";
import SlideFrame from "../SlideFrame";
import Words from "../Words";
import { formatCount, formatMonth } from "../wrappedFormat";
import type { SlideProps } from "./slideProps";

const rankedCount = 3;

export default function MonthsSlide({ stats }: SlideProps) {
  const reduceMotion = useReducedMotion();
  const months = stats.monthlyHours;
  const maxHours = Math.max(0.1, ...months.map((month) => month.hours));
  const peakIndex = months.findIndex((month) => month.hours === maxHours);
  const ranked = [...months].sort((left, right) => right.hours - left.hours).slice(0, rankedCount);

  return (
    <SlideFrame>
      <p className="wrapped-display text-6xl leading-[0.85]">
        <span className="block">
          <Words text="your top" />
        </span>
        <span className="block">
          <Words text="months" delay={0.12} />
        </span>
      </p>
      <ol className="flex flex-col border-t-4 border-current">
        {ranked.map((month, position) => (
          <motion.li
            key={month.month}
            className="flex items-center gap-4 border-b-4 border-current py-2"
            initial={reduceMotion ? { opacity: 0 } : { x: -60, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            transition={
              reduceMotion
                ? { duration: 0.3 }
                : { type: "spring", stiffness: 220, damping: 18, delay: 0.4 + position * 0.25 }
            }
          >
            <span aria-hidden="true" className="wrapped-display w-12 text-7xl text-[var(--wrappedAccent)]">
              {position + 1}
            </span>
            <span className="wrapped-display flex-1 text-5xl">{formatMonth(month.month)}</span>
            <span className="text-xl font-bold tabular-nums">
              {formatCount(month.hours)} {month.hours === 1 ? "hour" : "hours"}
            </span>
          </motion.li>
        ))}
      </ol>
      <div aria-hidden="true" className="mt-2 flex h-24 items-end gap-1">
        {months.map((month, position) => (
          <motion.div
            key={month.month}
            className={`flex-1 origin-bottom ${position === peakIndex ? "bg-[var(--wrappedAccent)]" : "bg-current"}`}
            style={{ height: `${Math.max(8, (month.hours / maxHours) * 100)}%` }}
            initial={reduceMotion ? { opacity: 0 } : { scaleY: 0 }}
            animate={{ scaleY: 1, opacity: 1 }}
            transition={
              reduceMotion
                ? { duration: 0.3 }
                : { type: "spring", stiffness: 200, damping: 18, delay: 1.1 + position * 0.06 }
            }
          />
        ))}
      </div>
    </SlideFrame>
  );
}
