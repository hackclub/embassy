"use client";

import { motion, useReducedMotion } from "motion/react";

export default function Words({
  text,
  className = "",
  delay = 0,
  stagger = 0.09
}: {
  text: string;
  className?: string;
  delay?: number;
  stagger?: number;
}) {
  const reduceMotion = useReducedMotion();
  const words = text.split(" ");
  return (
    <span className={className}>
      {words.map((word, position) => (
        <span key={`${word}-${position}`}>
          <span className="inline-block overflow-hidden px-[0.04em] py-[0.08em] align-bottom">
            <motion.span
              className="inline-block origin-bottom-left"
              initial={reduceMotion ? { opacity: 0 } : { y: "115%", rotate: 9, opacity: 0 }}
              animate={{ y: 0, rotate: 0, opacity: 1 }}
              transition={
                reduceMotion
                  ? { duration: 0.3 }
                  : { type: "spring", stiffness: 170, damping: 16, delay: delay + position * stagger }
              }
            >
              {word}
            </motion.span>
          </span>
          {position < words.length - 1 ? " " : null}
        </span>
      ))}
    </span>
  );
}
