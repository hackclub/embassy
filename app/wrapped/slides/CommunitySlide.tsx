"use client";

import { motion, useReducedMotion } from "motion/react";
import CountUp from "../CountUp";
import Shape from "../Shape";
import SlideFrame from "../SlideFrame";
import Words from "../Words";
import type { SlideProps } from "./slideProps";

export default function CommunitySlide({ stats }: SlideProps) {
  const reduceMotion = useReducedMotion();
  const blocks = [
    { value: stats.votes, unit: stats.votes === 1 ? ["vote", "cast"] : ["votes", "cast"] },
    {
      value: stats.referrals,
      unit: stats.referrals === 1 ? ["friend", "brought in"] : ["friends", "brought in"]
    }
  ].filter((block) => block.value > 0);

  return (
    <SlideFrame>
      <Shape
        pulse
        className="-bottom-16 -left-16 size-56"
        shapeClassName="rounded-full bg-[var(--wrappedAccent)]"
      />
      <p className="wrapped-display text-5xl leading-[0.9]">
        <span className="block">
          <Words text="you showed up" />
        </span>
        <span className="block">
          <Words text="for other makers" delay={0.15} />
        </span>
      </p>
      <div className="mt-2 flex flex-col border-t-4 border-current">
        {blocks.map((block, position) => (
          <motion.div
            key={block.unit.join(" ")}
            className="flex items-center gap-4 border-b-4 border-current py-3"
            initial={reduceMotion ? { opacity: 0 } : { x: position % 2 === 0 ? -90 : 90, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            transition={
              reduceMotion
                ? { duration: 0.3 }
                : { type: "spring", stiffness: 200, damping: 18, delay: 0.5 + position * 0.35 }
            }
          >
            <div className="wrapped-display min-w-[34%] text-[26cqw] leading-[0.8] tabular-nums">
              <CountUp value={block.value} delay={0.8 + position * 0.35} />
            </div>
            <p className="wrapped-display text-4xl leading-[1.05]">
              {block.unit.map((word) => (
                <span key={word} className="block">
                  {word}
                </span>
              ))}
            </p>
          </motion.div>
        ))}
      </div>
      <p className="text-xl font-bold leading-tight">a community is just people who keep showing up.</p>
    </SlideFrame>
  );
}
