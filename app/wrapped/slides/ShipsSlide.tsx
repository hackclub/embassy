"use client";

import GiantNumber from "../GiantNumber";
import Marquee from "../Marquee";
import Shape from "../Shape";
import SlideFrame from "../SlideFrame";
import Words from "../Words";
import { formatCount, formatHours, pluralize } from "../wrappedFormat";
import type { SlideProps } from "./slideProps";

function headline(stats: SlideProps["stats"]): { lead: string; value: number; title: string[]; note: string } {
  if (stats.ships.approved > 0) {
    return {
      lead: "you shipped",
      value: stats.ships.approved,
      title: [stats.ships.approved === 1 ? "project" : "projects", "shipped"],
      note: `${formatHours(stats.ships.hours)} of approved work and ${pluralize(stats.ships.stamps, "stamp")} earned.`
    };
  }
  if (stats.ships.projects > 0) {
    return {
      lead: "you submitted",
      value: stats.ships.projects,
      title: [stats.ships.projects === 1 ? "project" : "projects", "submitted"],
      note: "reviewers are on it. fingers crossed."
    };
  }
  return {
    lead: "you started",
    value: stats.projectsStarted,
    title: [stats.projectsStarted === 1 ? "project" : "projects", "started"],
    note: "every shipped thing starts as a started thing."
  };
}

export default function ShipsSlide({ stats }: SlideProps) {
  const copy = headline(stats);
  return (
    <SlideFrame>
      <Shape
        pulse
        className="-right-14 top-[14%] size-44"
        shapeClassName="rounded-full bg-[var(--wrappedAccent)]"
      />
      <p className="text-xl font-bold">
        <Words text={copy.lead} />
      </p>
      <GiantNumber value={copy.value} />
      <p className="wrapped-display text-5xl leading-[0.85]">
        {copy.title.map((word, position) => (
          <span key={word} className="block">
            <Words text={word} delay={0.7 + position * 0.12} />
          </span>
        ))}
      </p>
      {stats.ships.approved > 0 && stats.projectsStarted > stats.ships.approved ? (
        <p className="text-xl font-bold leading-tight">out of {formatCount(stats.projectsStarted)} you started.</p>
      ) : null}
      {stats.topProject ? (
        <div className="-mx-6 my-2 bg-current py-2">
          <Marquee
            text={`${stats.topProject.title} • ${formatHours(stats.topProject.hours)} •`}
            className="wrapped-display text-4xl text-[var(--wrappedBase)]"
            seconds={14}
          />
          <span className="sr-only">
            your biggest project: {stats.topProject.title}, {formatHours(stats.topProject.hours)}
          </span>
        </div>
      ) : null}
      <p className="text-xl font-bold leading-tight">{copy.note}</p>
    </SlideFrame>
  );
}
