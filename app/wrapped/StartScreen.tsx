"use client";

import { useEffect } from "react";
import Backdrop from "./Backdrop";
import { palettes, paletteStyle } from "./palettes";
import Shape from "./Shape";
import { CloseLink } from "./TopBar";
import Words from "./Words";
import { wrappedYear } from "./wrappedFormat";

export default function StartScreen({ onStart, demo }: { onStart: () => void; demo: boolean }) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onStart();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onStart]);

  return (
    <div className="fixed inset-0 overflow-hidden" style={paletteStyle(palettes.start)}>
      <Backdrop palette={palettes.start} slideId="start" />
      <div className="absolute right-3 top-6 z-30">
        <CloseLink />
      </div>
      {demo ? (
        <span className="absolute left-3 top-8 z-30 rounded-full border-2 border-current px-3 py-0.5 text-xs font-bold">
          demo data
        </span>
      ) : null}
      <div className="wrapped-column relative z-10 mx-auto flex h-dvh w-full max-w-[30rem] flex-col justify-center gap-10 px-6">
        <Shape
          entrance="scale"
          delay={0.2}
          className="-right-28 top-[8%] size-72"
          shapeClassName="rounded-full bg-[var(--wrappedAccent)]"
        />
        <h1 className="wrapped-display">
          <span className="block text-[46cqw] leading-[0.8]">
            <Words text={String(wrappedYear)} />
          </span>
          <span className="mt-2 block text-[28cqw] leading-[0.8]">
            <Words text="wrapped" delay={0.2} />
          </span>
        </h1>
        <div className="flex flex-col items-start gap-3">
          <button
            type="button"
            autoFocus
            onClick={onStart}
            className="rounded-full bg-[var(--wrappedInk)] px-10 py-4 text-2xl font-bold text-[var(--wrappedBase)] transition-transform active:scale-95 focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-current"
          >
            tap to start
          </button>
          <p className="text-base font-bold">sound on for the full ride.</p>
        </div>
      </div>
    </div>
  );
}
