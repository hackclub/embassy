"use client";

import { animate, useReducedMotion } from "motion/react";
import { useEffect, useRef } from "react";

function formatNumber(value: number, decimals: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
}

export default function CountUp({
  value,
  delay = 0.2,
  duration = 1.6,
  className
}: {
  value: number;
  delay?: number;
  duration?: number;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  const numberRef = useRef<HTMLSpanElement>(null);
  const decimals = Number.isInteger(value) ? 0 : (String(value).split(".")[1]?.length ?? 0);

  useEffect(() => {
    const node = numberRef.current;
    if (!node || reduceMotion) return;
    const controls = animate(0, value, {
      duration,
      delay,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => {
        node.textContent = formatNumber(latest, decimals);
      }
    });
    return () => controls.stop();
  }, [value, decimals, duration, delay, reduceMotion]);

  return (
    <>
      <span ref={numberRef} aria-hidden="true" className={className}>
        {formatNumber(reduceMotion ? value : 0, decimals)}
      </span>
      <span className="sr-only">{formatNumber(value, decimals)}</span>
    </>
  );
}
