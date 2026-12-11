"use client";

import { motion, useReducedMotion, type TargetAndTransition } from "motion/react";
import { useEffect, useRef } from "react";
import { useBeatCount } from "./useSong";

type Entrance = "scale" | "left" | "right" | "up" | "spin";

const hidden: Record<Entrance, TargetAndTransition> = {
  scale: { scale: 0 },
  left: { x: "-110%" },
  right: { x: "110%" },
  up: { y: "110%" },
  spin: { scale: 0, rotate: -120 }
};

export default function Shape({
  entrance = "scale",
  delay = 0,
  pulse = false,
  className = "",
  shapeClassName = "",
  children
}: {
  entrance?: Entrance;
  delay?: number;
  pulse?: boolean;
  className?: string;
  shapeClassName?: string;
  children?: React.ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const outerRef = useRef<HTMLDivElement>(null);
  const beat = useBeatCount(pulse && !reduceMotion);

  useEffect(() => {
    if (beat === 0) return;
    outerRef.current?.animate(
      [{ transform: "scale(1.06)" }, { transform: "scale(1)" }],
      { duration: 300, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }
    );
  }, [beat]);

  return (
    <div ref={outerRef} aria-hidden="true" className={`pointer-events-none absolute -z-10 ${className}`}>
      <motion.div
        className={`size-full ${shapeClassName}`}
        initial={reduceMotion ? { opacity: 0 } : hidden[entrance]}
        animate={{ scale: 1, x: 0, y: 0, rotate: 0, opacity: 1 }}
        transition={
          reduceMotion
            ? { duration: 0.3 }
            : { type: "spring", stiffness: 190, damping: 17, delay }
        }
      >
        {children}
      </motion.div>
    </div>
  );
}
