"use client";

import { motion, useReducedMotion } from "motion/react";
import Shape from "../Shape";
import SlideFrame from "../SlideFrame";
import Words from "../Words";
import { formatDayParts, formatHours } from "../wrappedFormat";
import type { SlideProps } from "./slideProps";

export default function BusiestDaySlide({ stats }: SlideProps) {
  const reduceMotion = useReducedMotion();
  if (!stats.busiestDay) return null;
  const parts = formatDayParts(stats.busiestDay.day);
  const favourite = stats.favouriteWeekday;

  return (
    <SlideFrame>
      <Shape
        entrance="right"
        delay={0.2}
        className="-right-6 top-[19%] h-5 w-40"
        shapeClassName="bg-current"
      />
      <p className="wrapped-display text-5xl leading-[0.9]">
        <span className="block">
          <Words text="your biggest" />
        </span>
        <span className="block">
          <Words text="day was" delay={0.12} />
        </span>
      </p>
      <motion.div
        className="relative mx-auto my-2 w-full max-w-[19rem] bg-[var(--wrappedAccent)]"
        initial={reduceMotion ? { opacity: 0 } : { scale: 1.6, rotate: 10, opacity: 0 }}
        animate={{ scale: 1, rotate: reduceMotion ? 0 : -3, opacity: 1 }}
        transition={
          reduceMotion ? { duration: 0.3 } : { type: "spring", stiffness: 240, damping: 15, delay: 0.5 }
        }
      >
        <span aria-hidden="true" className="absolute -top-3 left-8 h-7 w-3 bg-current" />
        <span aria-hidden="true" className="absolute -top-3 right-8 h-7 w-3 bg-current" />
        <p className="wrapped-display bg-current py-3 text-center text-4xl">
          <span className="text-[var(--wrappedAccent)]">{parts.month}</span>
        </p>
        <p className="wrapped-display pt-6 text-center text-[11rem] leading-[0.8]">{parts.dayOfMonth}</p>
        <p className="wrapped-display pb-5 pt-4 text-center text-4xl">{parts.weekday}</p>
      </motion.div>
      <p className="wrapped-display text-4xl leading-[0.9]">{formatHours(stats.busiestDay.hours)} in one day</p>
      {favourite ? (
        <p className="text-xl font-bold leading-tight">{favourite.weekday}s are where you do your best work.</p>
      ) : null}
    </SlideFrame>
  );
}
