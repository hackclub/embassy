"use client";

import type { ExploreZine } from "./zineData";
import styles from "./zineMarquee.module.css";

// enough covers to fill a very wide screen before the loop repeats
const minCovers = 14;
const secondsPerCover = 5;

function ZineCard({ zine, copy }: { zine: ExploreZine; copy: boolean }) {
  const content = (
    <>
      <span className="block aspect-[3/4] overflow-hidden rounded-md border border-black/10 bg-white shadow-[0_2px_8px_rgba(0,0,0,0.12)] dark:border-white/10 dark:bg-[#1c1c1f]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={zine.zineUrl}
          alt={copy ? "" : `${zine.title} zine cover`}
          decoding="async"
          draggable={false}
          className="h-full w-full object-cover"
        />
      </span>
      <span className="mt-2 block truncate text-sm leading-tight font-medium">{zine.title}</span>
      <span className="block truncate text-xs text-govuk-text-muted dark:text-white/65">
        by @{zine.author}
      </span>
    </>
  );
  const className = `${styles.card} block w-40 shrink-0 font-polysans sm:w-52`;
  if (!zine.href) {
    return (
      <div className={className} aria-hidden={copy || undefined}>
        {content}
      </div>
    );
  }
  return (
    <a
      href={zine.href}
      target="_blank"
      rel="noopener noreferrer"
      aria-hidden={copy || undefined}
      tabIndex={copy ? -1 : undefined}
      className={`${className} rounded-md focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-govuk-blue`}
    >
      {content}
    </a>
  );
}

export default function ZineMarquee({ zines }: { zines: ExploreZine[] }) {
  if (zines.length === 0) return null;
  const repeats = Math.ceil(minCovers / zines.length);
  const covers = Array.from({ length: repeats * 2 }, () => zines).flat();

  return (
    <section
      aria-label="Zines"
      className={`${styles.band} mb-4`}
      // tabbing to a cover scrolls the band, so put it back when focus leaves
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.scrollLeft = 0;
      }}
    >
      <div className={styles.tilt}>
        <div
          className={styles.track}
          style={
            {
              "--slideSeconds": `${repeats * zines.length * secondsPerCover}s`,
            } as React.CSSProperties
          }
        >
          {covers.map((zine, index) => (
            <ZineCard key={index} zine={zine} copy={index >= zines.length} />
          ))}
        </div>
      </div>
    </section>
  );
}
