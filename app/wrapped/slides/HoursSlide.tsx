"use client";

import { motion, useReducedMotion } from "motion/react";
import GiantNumber from "../GiantNumber";
import Shape from "../Shape";
import SlideFrame from "../SlideFrame";
import Words from "../Words";
import { pluralize } from "../wrappedFormat";
import type { SlideProps } from "./slideProps";

export default function HoursSlide({ stats }: SlideProps) {
  const reduceMotion = useReducedMotion();
  const unitWords = stats.loggedHours === 1 ? ["hour", "of making"] : ["hours", "of making"];
  return (
    <SlideFrame>
      <Shape
        entrance="up"
        delay={0.3}
        className="-bottom-10 left-6 h-44 w-24"
        shapeClassName="bg-[var(--wrappedAccent)]"
      />
      <Shape
        entrance="up"
        delay={0.45}
        className="-bottom-10 left-[7.5rem] h-28 w-24"
        shapeClassName="bg-[var(--wrappedAccent)]"
      />
      <p className="text-xl font-bold">
        <Words text="this year you logged" />
      </p>
      <GiantNumber value={stats.loggedHours} />
      <p className="wrapped-display text-6xl leading-[0.85]">
        <span className="block">
          <Words text={unitWords[0] ?? ""} delay={0.8} />
        </span>
        <span className="block">
          <Words text={unitWords[1] ?? ""} delay={0.95} />
        </span>
      </p>
      <p className="max-w-[26ch] text-xl font-bold leading-tight">
        spread over {pluralize(stats.activeDays, "day")} of actually doing it.
      </p>
      {stats.topPercent !== null ? (
        <motion.div
          className="absolute right-5 top-24 grid size-32 place-items-center rounded-full bg-[var(--wrappedAccent)] text-center text-[#F2F2F2]"
          initial={reduceMotion ? { opacity: 0 } : { scale: 0, rotate: -40 }}
          animate={{ scale: 1, rotate: reduceMotion ? 0 : 8, opacity: 1 }}
          transition={
            reduceMotion
              ? { duration: 0.3, delay: 0.4 }
              : { type: "spring", stiffness: 240, damping: 14, delay: 1.8 }
          }
        >
          <p className="wrapped-display text-4xl leading-[0.9]">
            top
            <span className="block text-5xl">{stats.topPercent}%</span>
          </p>
        </motion.div>
      ) : null}
    </SlideFrame>
  );
}
