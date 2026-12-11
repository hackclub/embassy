"use client";

import GiantNumber from "../GiantNumber";
import Shape from "../Shape";
import SlideFrame from "../SlideFrame";
import Typewriter from "../Typewriter";
import Words from "../Words";
import { formatCount } from "../wrappedFormat";
import type { SlideProps } from "./slideProps";

const stripes = ["top-20 w-[70%]", "top-28 w-[52%]", "top-36 w-[84%]"];

export default function JournalSlide({ stats }: SlideProps) {
  return (
    <SlideFrame>
      {stripes.map((placement, position) => (
        <Shape
          key={placement}
          entrance="left"
          delay={0.3 + position * 0.15}
          pulse={position === 0}
          className={`left-0 h-4 ${placement}`}
          shapeClassName="bg-[var(--wrappedAccent)]"
        />
      ))}
      <p className="text-xl font-bold">
        <Words text="dear journal," />
      </p>
      <GiantNumber value={stats.journalEntries} />
      <p className="wrapped-display text-6xl leading-[0.85]">
        <span className="block">
          <Words text={stats.journalEntries === 1 ? "entry" : "entries"} delay={0.6} />
        </span>
        <span className="block">
          <Words text="written" delay={0.72} />
        </span>
      </p>
      {stats.journalWords > 0 ? (
        <p className="min-h-10 text-3xl font-bold leading-tight text-[var(--wrappedAccent)]">
          <Typewriter
            text={`${formatCount(stats.journalWords)} ${stats.journalWords === 1 ? "word" : "words"}`}
            delayMs={1300}
          />
        </p>
      ) : null}
      <p className="text-xl font-bold leading-tight">future you is going to love reading this.</p>
    </SlideFrame>
  );
}
