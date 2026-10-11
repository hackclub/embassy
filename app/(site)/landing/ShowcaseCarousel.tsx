"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

export type PrizeItem = {
  src: string;
  alt: string;
  caption: string;
  author: string;
  width: number;
  height: number;
};

/** Past prizes for the "Check these out" gallery. Final captions TBD. */
const ITEMS: PrizeItem[] = [
  {
    src: "/stuff/yubikey.webp",
    alt: "A YubiKey",
    caption: "A YubiKey, for extra security",
    author: "Hack Club",
    width: 600,
    height: 600,
  },
  {
    src: "/stuff/neo.webp",
    alt: "A Neo thing",
    caption: "Neo — say hi to your maker",
    author: "Hack Club",
    width: 600,
    height: 530,
  },
  {
    src: "/stuff/casio.webp",
    alt: "A Casio something",
    caption: "Casio, and things you did not expect",
    author: "Hack Club",
    width: 500,
    height: 500,
  },
  {
    src: "/stuff/HAJ.webp",
    alt: "A plush shark",
    caption: "HAJ, no further questions asked",
    author: "Hack Club",
    width: 600,
    height: 419,
  },
  {
    src: "/stuff/Proton.jpg",
    alt: "Proton",
    caption: "Proton — for projects that need mail",
    author: "Hack Club",
    width: 800,
    height: 800,
  },
  {
    src: "/stuff/passport.png",
    alt: "A Hack Club passport sticker",
    caption: "Your Passport, in the post",
    author: "Hack Club",
    width: 550,
    height: 590,
  },
];

export default function ShowcaseCarousel({
  eyebrow,
  title,
  titleId,
}: {
  eyebrow: string;
  title: ReactNode;
  titleId?: string;
}) {
  const trackRef = useRef<HTMLUListElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);
  const dragging = useRef(false);
  const dragStart = useRef({ x: 0, scroll: 0 });

  const sync = useCallback(() => {
    const track = trackRef.current;
    const fill = fillRef.current;
    if (!track || !fill) return;
    const max = track.scrollWidth - track.clientWidth;
    const ratio = max > 0 ? track.scrollLeft / max : 0;
    fill.style.transform = `scaleX(${ratio.toFixed(4)})`;
    fill.parentElement?.setAttribute("aria-valuenow", String(Math.round(ratio * 100)));
    setAtStart(track.scrollLeft <= 1);
    setAtEnd(track.scrollLeft >= max - 1);
  }, []);

  useEffect(() => {
    sync();
    const track = trackRef.current;
    if (!track) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    };
    track.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      track.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [sync]);

  const step = useCallback((dir: 1 | -1) => {
    const track = trackRef.current;
    if (!track) return;
    const card = track.querySelector<HTMLElement>(".rw-prizes__item");
    track.scrollBy({ left: dir * ((card?.offsetWidth ?? 320) + 24), behavior: "smooth" });
  }, []);

  return (
    <div>
      <div className="rw-prizes__head">
        <div>
          <span className="rw-eyebrow">{eyebrow}</span>
          <h2 id={titleId} className="rw-h2">
            {title}
          </h2>
        </div>
        <div className="rw-prizes__arrows">
          <button
            type="button"
            className="rw-arrow"
            aria-label="Scroll past prizes back"
            disabled={atStart}
            onClick={() => step(-1)}
          >
            ←
          </button>
          <button
            type="button"
            className="rw-arrow"
            aria-label="Scroll past prizes forward"
            disabled={atEnd}
            onClick={() => step(1)}
          >
            →
          </button>
        </div>
      </div>
      <ul
        ref={trackRef}
        className="rw-prizes__track"
        data-check-group
        onPointerDown={(e) => {
          const track = trackRef.current;
          if (!track) return;
          dragging.current = true;
          dragStart.current = { x: e.clientX, scroll: track.scrollLeft };
        }}
        onPointerMove={(e) => {
          const track = trackRef.current;
          if (!track || !dragging.current) return;
          track.scrollLeft = dragStart.current.scroll - (e.clientX - dragStart.current.x);
        }}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
        onPointerLeave={() => (dragging.current = false)}
      >
        {ITEMS.map((item) => (
          <li className="rw-prizes__item" key={item.src}>
            <figure className="rw-prize" data-check>
              <div className="rw-prize__media">
                <Image
                  src={item.src}
                  alt={item.alt}
                  width={item.width}
                  height={item.height}
                  loading="lazy"
                  decoding="async"
                  sizes="(max-width: 768px) 70vw, 320px"
                  draggable={false}
                />
              </div>
              <figcaption className="rw-prize__caption">
                <span className="rw-prize__title">{item.caption}</span>
                <span className="rw-prize__meta">{item.author}</span>
              </figcaption>
            </figure>
          </li>
        ))}
      </ul>
      <div
        className="rw-prizes__progress"
        role="progressbar"
        aria-label="Past prizes scroll position"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={0}
      >
        <div className="rw-prizes__fill" ref={fillRef} />
      </div>
    </div>
  );
}
