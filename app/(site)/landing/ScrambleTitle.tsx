"use client";

import { useEffect, useRef, useState } from "react";

const NOISE = "%^&@#$*!?<>[]{}~+=/\\:;0123456789";

const rand = () => NOISE[Math.floor(Math.random() * NOISE.length)] ?? "%";

type Glyph = { ch: string; v: number };

const fresh = (text: string): Glyph[] =>
  text.split("").map((ch) => ({ ch, v: 0 }));

/**
 * Traveling scramble wave. While hover/focus is held, one character at a
 * time (left to right) flips to a new random glyph; once the whole word is
 * garbled the wave loops back to the start and re-scrambles the already
 * scrambled characters with fresh ones. Each flip bumps the glyph's key,
 * replaying a short fade/slide so the change morphs instead of popping.
 * Releasing snaps back to the text. Reduced-motion and touch-primary
 * render plain text with no timers.
 */
export default function ScrambleTitle({ text }: { text: string }) {
  const [glyphs, setGlyphs] = useState<Glyph[]>(() => fresh(text));
  const interval = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(
    () => () => {
      if (interval.current) clearInterval(interval.current);
    },
    [],
  );

  const start = () => {
    if (interval.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (window.matchMedia("(hover: none)").matches) return;
    const working = fresh(text);
    let i = 0;
    interval.current = setInterval(() => {
      const pos = i % working.length;
      const g = working[pos];
      if (g !== undefined && g.ch !== " ") {
        working[pos] = { ch: rand(), v: g.v + 1 };
      }
      i++;
      setGlyphs([...working]);
    }, 160);
  };

  const stop = () => {
    if (interval.current) {
      clearInterval(interval.current);
      interval.current = null;
    }
    setGlyphs(fresh(text));
  };

  return (
    <h1
      onMouseEnter={start}
      onMouseLeave={stop}
      onFocus={start}
      onBlur={stop}
      tabIndex={0}
      aria-label={text}
      title="hover me"
      style={{ cursor: "default" }}
    >
      <span aria-hidden="true" style={{ whiteSpace: "pre" }}>
        {glyphs.map((g, i) => (
          <span key={`${i}-${g.v}`} className="embassy-scramble-char">
            {g.ch}
          </span>
        ))}
      </span>
    </h1>
  );
}
