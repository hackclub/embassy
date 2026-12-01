"use client";

import { useRef, useState } from "react";

export type ReviewSlide = {
  id: string;
  title: string;
  outcome: string;
  toneClass: string;
  stamps: number | null;
  when: string;
  note: string;
};

export default function ReviewCarousel({ slides }: { slides: ReviewSlide[] }) {
  const trackRef = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState(0);

  function goTo(slideIndex: number) {
    const track = trackRef.current;
    if (!track) return;
    track.scrollTo({
      left: slideIndex * track.clientWidth,
      behavior: "smooth",
    });
  }

  return (
    <div className="mt-3 flex min-h-0 flex-1 flex-col">
      <ul
        ref={trackRef}
        aria-label="reviewer messages"
        className="flex flex-1 snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onScroll={(event) => {
          const track = event.currentTarget;
          setActive(
            Math.round(track.scrollLeft / Math.max(track.clientWidth, 1)),
          );
        }}
      >
        {slides.map((slide, slideIndex) => (
          <li
            key={slide.id}
            aria-label={`${slideIndex + 1} of ${slides.length}`}
            className="flex w-full shrink-0 snap-start px-0.5"
          >
            <div className="flex w-full flex-col rounded-xl bg-white/40 px-3 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)] dark:bg-white/[0.06] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`rounded-md px-1.5 py-0.5 font-medium ${slide.toneClass}`}
                >
                  {slide.outcome}
                </span>
                <span className="min-w-0 truncate font-semibold">
                  {slide.title}
                </span>
                {slide.stamps ? (
                  <span className="tabular-nums opacity-70">
                    +{slide.stamps} stamps
                  </span>
                ) : null}
                <span className="ml-auto opacity-60">{slide.when}</span>
              </div>
              <p className="mt-2 line-clamp-5 text-sm leading-5 whitespace-pre-line">
                {slide.note}
              </p>
            </div>
          </li>
        ))}
      </ul>
      {slides.length > 1 && (
        <div className="mt-3 flex justify-center gap-1.5">
          {slides.map((slide, slideIndex) => (
            <button
              key={slide.id}
              type="button"
              aria-label={`show message ${slideIndex + 1}`}
              aria-current={slideIndex === active}
              onClick={() => goTo(slideIndex)}
              className={`h-2 rounded-full bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.15)] transition-all duration-300 ${
                slideIndex === active
                  ? "w-5 opacity-100"
                  : "w-2 opacity-50 hover:opacity-80"
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
