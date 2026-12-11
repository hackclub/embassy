"use client";

import { useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

export default function Typewriter({
  text,
  delayMs = 600,
  charMs = 90,
  className
}: {
  text: string;
  delayMs?: number;
  charMs?: number;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  const [typed, setTyped] = useState(0);

  useEffect(() => {
    if (reduceMotion) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const starter = setTimeout(() => {
      timer = setInterval(() => {
        setTyped((current) => {
          if (current >= text.length && timer) clearInterval(timer);
          return Math.min(current + 1, text.length);
        });
      }, charMs);
    }, delayMs);
    return () => {
      clearTimeout(starter);
      if (timer) clearInterval(timer);
    };
  }, [text, delayMs, charMs, reduceMotion]);

  const visible = reduceMotion ? text : text.slice(0, typed);
  return (
    <>
      <span aria-hidden="true" className={className}>
        {visible}
        {reduceMotion ? null : <span className="wrapped-blink">|</span>}
      </span>
      <span className="sr-only">{text}</span>
    </>
  );
}
