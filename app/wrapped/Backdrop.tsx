"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { WrappedPalette } from "./palettes";

export default function Backdrop({ palette, slideId }: { palette: WrappedPalette; slideId: string }) {
  const reduceMotion = useReducedMotion();

  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 overflow-hidden"
      style={{ backgroundColor: palette.base }}
    >
      <AnimatePresence initial={false}>
        <motion.div
          key={slideId}
          className="absolute inset-0"
          style={{ backgroundColor: palette.base }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          // stays under the incoming layer so the colours crossfade
          exit={{ opacity: 0.99 }}
          transition={{ duration: reduceMotion ? 0.2 : 0.5 }}
        />
      </AnimatePresence>
    </div>
  );
}
