"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

const arrowClass =
  "absolute top-[38%] z-10 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-black/15 bg-white/90 text-lg shadow-md backdrop-blur transition-opacity hover:bg-white focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue disabled:pointer-events-none disabled:opacity-0 sm:flex dark:border-white/20 dark:bg-black/70 dark:hover:bg-black";

export default function ZineScroller({ children }: { children: ReactNode }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const update = () => {
      setCanGoBack(track.scrollLeft > 4);
      setCanGoForward(track.scrollLeft + track.clientWidth < track.scrollWidth - 4);
    };
    // a plain mouse wheel only scrolls vertically, so turn it sideways while over the shelf
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      const atStart = track.scrollLeft <= 0 && event.deltaY < 0;
      const atEnd =
        track.scrollLeft + track.clientWidth >= track.scrollWidth - 1 && event.deltaY > 0;
      if (atStart || atEnd) return;
      event.preventDefault();
      track.scrollBy({ left: event.deltaY });
    };
    update();
    track.addEventListener("scroll", update, { passive: true });
    track.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("resize", update);
    return () => {
      track.removeEventListener("scroll", update);
      track.removeEventListener("wheel", onWheel);
      window.removeEventListener("resize", update);
    };
  }, []);

  const scrollByPage = (direction: number) => {
    const track = trackRef.current;
    if (!track) return;
    track.scrollBy({ left: direction * track.clientWidth * 0.8, behavior: "smooth" });
  };

  return (
    <div className="relative">
      <button
        type="button"
        aria-label="previous zines"
        disabled={!canGoBack}
        onClick={() => scrollByPage(-1)}
        className={`${arrowClass} left-1`}
      >
        ‹
      </button>
      <div
        ref={trackRef}
        className="-mx-1 flex max-w-full snap-x snap-mandatory scroll-px-1 gap-5 overflow-x-auto overscroll-x-contain px-1 pt-2 pb-4 [scrollbar-width:thin]"
      >
        {children}
      </div>
      <button
        type="button"
        aria-label="more zines"
        disabled={!canGoForward}
        onClick={() => scrollByPage(1)}
        className={`${arrowClass} right-1`}
      >
        ›
      </button>
    </div>
  );
}
