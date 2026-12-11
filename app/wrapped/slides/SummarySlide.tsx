"use client";

import { motion, useReducedMotion } from "motion/react";
import ShareButton from "../ShareButton";
import SlideFrame from "../SlideFrame";
import WrappedPoster from "../WrappedPoster";
import type { SlideProps } from "./slideProps";

const secondaryButton =
  "flex-1 rounded-full border-2 border-current px-4 py-3 text-center text-base font-bold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-current";

export default function SummarySlide({ stats, shareUrl, onReplay }: SlideProps) {
  const reduceMotion = useReducedMotion();
  return (
    <SlideFrame className="justify-start gap-4 overflow-y-auto pb-6 pt-16">
      <motion.div
        initial={reduceMotion ? { opacity: 0 } : { y: 120, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={reduceMotion ? { duration: 0.3 } : { type: "spring", stiffness: 170, damping: 18 }}
      >
        <WrappedPoster stats={stats} />
      </motion.div>
      <div className="mx-auto flex w-full max-w-[22rem] flex-col gap-2">
        {shareUrl ? <ShareButton shareUrl={shareUrl} /> : null}
        <div className="flex gap-2">
          <button type="button" onClick={onReplay} className={secondaryButton}>
            watch again
          </button>
          <a href="/me" className={secondaryButton}>
            back to home
          </a>
        </div>
      </div>
    </SlideFrame>
  );
}
