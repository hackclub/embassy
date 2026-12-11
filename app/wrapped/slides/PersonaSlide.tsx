"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { fireConfetti } from "../fireConfetti";
import { palettes } from "../palettes";
import { personaCopy } from "../personaCopy";
import Shape from "../Shape";
import SlideFrame from "../SlideFrame";
import Words from "../Words";
import type { SlideProps } from "./slideProps";

const buildUpMs = 2300;

export default function PersonaSlide({ stats }: SlideProps) {
  const reduceMotion = useReducedMotion();
  const persona = personaCopy[stats.persona];
  const [revealed, setRevealed] = useState(false);
  const titleWords = persona.title.split(" ");
  const longestWord = Math.max(...titleWords.map((word) => word.length));
  const titleSize = Math.min(40, 215 / longestWord);

  useEffect(() => {
    const timer = setTimeout(() => setRevealed(true), reduceMotion ? 600 : buildUpMs);
    return () => clearTimeout(timer);
  }, [reduceMotion]);

  useEffect(() => {
    if (!revealed || reduceMotion) return;
    const { ink, accent, base } = palettes.persona;
    void fireConfetti([ink, accent, base]);
  }, [revealed, reduceMotion]);

  return (
    <SlideFrame>
      <AnimatePresence mode="wait">
        {revealed ? (
          <motion.div
            key="reveal"
            className="flex flex-col gap-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
          >
            <Shape
              pulse
              className="-right-20 top-[18%] size-[26rem]"
              shapeClassName="rounded-full bg-[var(--wrappedAccent)]"
            />
            <p className="text-xl font-bold">you are</p>
            <h2 className="wrapped-display" style={{ fontSize: `${titleSize}cqw` }}>
              {titleWords.map((word, position) => (
                <span key={word} className={`block ${position === 0 && titleWords.length > 1 ? "text-[0.55em]" : ""}`}>
                  <Words text={word} delay={0.2 + position * 0.15} stagger={0.15} />
                </span>
              ))}
            </h2>
            <motion.p
              className="max-w-[26ch] text-xl font-bold leading-tight"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: reduceMotion ? 0.2 : 1 }}
            >
              {persona.blurb}
            </motion.p>
          </motion.div>
        ) : (
          <motion.div
            key="build"
            className="flex flex-col gap-6"
            exit={{ opacity: 0, scale: 0.8 }}
            transition={{ duration: 0.25 }}
          >
            <p className="wrapped-display text-7xl leading-[0.85]">
              <span className="block">your maker</span>
              <span className="block">persona is</span>
            </p>
            <div className="flex gap-3" aria-hidden="true">
              {[0, 1, 2].map((position) => (
                <motion.span
                  key={position}
                  className="size-6 bg-current"
                  animate={reduceMotion ? { opacity: 1 } : { scale: [1, 1.6, 1], opacity: [0.35, 1, 0.35] }}
                  transition={{ duration: 0.54, repeat: Infinity, delay: position * 0.18 }}
                />
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </SlideFrame>
  );
}
