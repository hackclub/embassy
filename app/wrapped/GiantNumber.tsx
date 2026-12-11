"use client";

import CountUp from "./CountUp";
import { formatCount } from "./wrappedFormat";

// sized in cqw so the digits fill the slide column whatever its width
export default function GiantNumber({
  value,
  delay,
  className = ""
}: {
  value: number;
  delay?: number;
  className?: string;
}) {
  const length = Math.max(2, formatCount(value).length);
  const size = Math.min(44, 215 / length);
  return (
    <div
      className={`wrapped-display whitespace-nowrap leading-[0.8] tabular-nums ${className}`}
      style={{ fontSize: `${size}cqw` }}
    >
      <CountUp value={value} delay={delay} />
    </div>
  );
}
