"use client";

import { motion, useReducedMotion } from "motion/react";
import GiantNumber from "../GiantNumber";
import Shape from "../Shape";
import SlideFrame from "../SlideFrame";
import Words from "../Words";
import { formatCount } from "../wrappedFormat";
import type { SlideProps } from "./slideProps";

export default function StampsSlide({ stats }: SlideProps) {
  const reduceMotion = useReducedMotion();
  const rows = [
    { label: "spent", value: formatCount(stats.stampsSpent) },
    { label: "orders", value: formatCount(stats.orders) },
    ...(stats.favouriteItem ? [{ label: "favourite", value: stats.favouriteItem }] : [])
  ];
  return (
    <SlideFrame>
      <Shape
        entrance="spin"
        pulse
        className="right-6 top-24 size-24 rotate-12"
        shapeClassName="grid place-items-center bg-[var(--wrappedAccent)]"
      >
        <span className="size-16 border-4 border-[var(--wrappedBase)]" />
      </Shape>
      <p className="text-xl font-bold">
        <Words text="you earned" />
      </p>
      <GiantNumber value={stats.stampsEarned} />
      <p className="wrapped-display text-6xl leading-[0.85]">
        <Words text={stats.stampsEarned === 1 ? "stamp" : "stamps"} delay={0.6} />
      </p>
      {stats.orders > 0 ? (
        <ul className="mt-2 flex flex-col border-t-4 border-current">
          {rows.map((row, position) => (
            <motion.li
              key={row.label}
              className="flex items-baseline justify-between gap-4 border-b-4 border-current py-2"
              initial={reduceMotion ? { opacity: 0 } : { x: 60, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              transition={
                reduceMotion
                  ? { duration: 0.3 }
                  : { type: "spring", stiffness: 220, damping: 18, delay: 1 + position * 0.2 }
              }
            >
              <span className="text-sm font-bold uppercase tracking-wider">{row.label}</span>
              <span className="wrapped-display truncate text-3xl">{row.value}</span>
            </motion.li>
          ))}
        </ul>
      ) : (
        <p className="text-xl font-bold leading-tight">the shop is open whenever you are.</p>
      )}
    </SlideFrame>
  );
}
