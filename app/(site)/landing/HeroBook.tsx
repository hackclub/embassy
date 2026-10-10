"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import Image from "next/image";

const SPREADS: { left: [string, string]; right: [string, string] }[] = [
  { left: ["image 1", "image 2"], right: ["image 3", "image 4"] },
  { left: ["image 5", "image 6"], right: ["image 7", "image 8"] },
  { left: ["image 9", "image 10"], right: ["image 11", "image 12"] },
];

/** Committed page index. CLOSED shows the cover art instead of a spread. */
const CLOSED = -1;
/** Delay before the closed cover automatically flips to the first spread. */
const AUTO_OPEN_MS = 1000;

// The turning leaves rest flat; each flip swings one a full half-turn to the
// other side, where the pre-staged spread underneath makes the swap invisible.
const LEAF_R_REST = "perspective(1200px) rotateY(0deg)";
const LEAF_R_TURNED = "perspective(1200px) rotateY(180deg)";
const LEAF_L_REST = "perspective(1200px) rotateY(0deg)";
const LEAF_L_TURNED = "perspective(1200px) rotateY(-180deg)";

/**
 * Hero book: the closed passport cover, opening onto placeholder spreads.
 *
 * - On load the cover art (`/embassy-passport.png`) is visible, then after
 *   ~1s it flips open to the first spread on its own.
 * - Clicking the right half flips forward; clicking the left half flips back.
 * - Flipping back from the first spread closes the passport again, showing
 *   the cover art. The last spread is the end: clicking right just nudges.
 *
 * Cover open/close is a midpoint swap: the wrapper turns edge-on, the branch
 * swaps while edge-on (invisible), then it turns back flat. Spread-to-spread
 * turns reuse the two-leaf mechanism, with the neighbouring spreads
 * pre-staged underneath so each swap is seamless.
 *
 * The fly-in on page load is the same motion HeroPassportIntro used: the book
 * starts at the centre of the viewport, slightly enlarged, and travels to its
 * natural spot in the hero art column.
 */
export default function HeroBook() {
  const flyRef = useRef<HTMLSpanElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const leafLRef = useRef<HTMLDivElement>(null);
  const leafRRef = useRef<HTMLDivElement>(null);
  const flippingRef = useRef(false);
  const spreadRef = useRef(CLOSED);
  const turnRef = useRef<(direction: 1 | -1, auto?: boolean) => void>(() => {});
  const autoTimerRef = useRef<number | null>(null);
  const [spread, setSpread] = useState(CLOSED);

  useEffect(() => {
    const el = flyRef.current;
    if (!el) return;
    let flight: Animation | undefined;
    // requestAnimationFrame (same pattern as app/Scramble.tsx): measure and
    // start only once layout has settled after first paint.
    const raf = requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect();
      // Reduced motion, or a box that isn't laid out (background tab at load):
      // just appear in place, no flight.
      if (
        window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
        rect.width === 0
      ) {
        el.style.opacity = "";
        return;
      }
      const dx = window.innerWidth / 2 - (rect.left + rect.width / 2);
      const dy = window.innerHeight / 2 - (rect.top + rect.height / 2);
      // Start enlarged, but never wider than 90% of the viewport: on a phone the
      // resting book is already most of the screen, so a fixed zoom overflows.
      const scale = Math.min(1.45, (window.innerWidth * 0.9) / rect.width);
      el.style.opacity = "";
      // A beat mid-flight: the book travels to just under halfway, holds ~16% of the
      // run (the duplicated keyframe), then finishes. The hold needs explicit
      // offsets or WAAPI spaces the four frames evenly and the pause vanishes.
      const mx = dx * 0.45;
      const my = dy * 0.45;
      const midScale = 1 + (scale - 1) * 0.45;
      const mid = `translate(${mx}px, ${my}px) scale(${midScale})`;
      flight = el.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, offset: 0 },
          { transform: mid, offset: 0.42 },
          { transform: mid, offset: 0.58 },
          { transform: "translate(0px, 0px) scale(1)", offset: 1 },
        ],
        { duration: 1400, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
      );
    });
    return () => {
      cancelAnimationFrame(raf);
      flight?.cancel();
    };
  }, []);

  // Auto-open once, shortly after load. A manual flip first cancels it, so a
  // fast clicker never gets double-flipped by the timer firing late.
  useEffect(() => {
    autoTimerRef.current = window.setTimeout(() => {
      autoTimerRef.current = null;
      turnRef.current(1, true);
    }, AUTO_OPEN_MS);
    return () => {
      if (autoTimerRef.current !== null) {
        window.clearTimeout(autoTimerRef.current);
        autoTimerRef.current = null;
      }
    };
  }, []);

  const flipCover = (next: number) => {
    const wrap = wrapRef.current;
    // Reduced motion: swap instantly, no flip.
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !wrap
    ) {
      spreadRef.current = next;
      setSpread(next);
      return;
    }
    flippingRef.current = true;
    // Turn edge-on, swap the branch while edge-on (invisible), turn back.
    // Closing hinges the other way so it reads as flipping back, not forward.
    const edge = next === CLOSED ? "-90deg" : "90deg";
    const out = wrap.animate(
      [
        { transform: "perspective(1200px) rotateY(0deg)" },
        { transform: `perspective(1200px) rotateY(${edge})` },
      ],
      { duration: 300, easing: "ease-in", fill: "forwards" },
    );
    out.onfinish = () => {
      // Commit the new branch while the wrapper is edge-on, then turn back in
      // the same task: the swap never paints, so there is no flicker.
      spreadRef.current = next;
      flushSync(() => {
        setSpread(next);
      });
      const back = wrap.animate(
        [
          { transform: `perspective(1200px) rotateY(${edge})` },
          { transform: "perspective(1200px) rotateY(0deg)" },
        ],
        { duration: 350, easing: "ease-out", fill: "forwards" },
      );
      back.onfinish = () => {
        back.cancel();
        flippingRef.current = false;
      };
      back.oncancel = () => {
        flippingRef.current = false;
      };
      out.cancel();
    };
    out.oncancel = () => {
      flippingRef.current = false;
    };
  };

  const flipLeaf = (next: number, direction: 1 | -1) => {
    const leaf = direction === 1 ? leafRRef.current : leafLRef.current;
    // Reduced motion: swap spreads instantly, no flip.
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !leaf
    ) {
      spreadRef.current = next;
      setSpread(next);
      return;
    }
    flippingRef.current = true;
    // The travelling leaf paints above its resting sibling while it crosses.
    leaf.style.zIndex = "3";
    const flip = leaf.animate(
      [
        { transform: direction === 1 ? LEAF_R_REST : LEAF_L_REST },
        { transform: direction === 1 ? LEAF_R_TURNED : LEAF_L_TURNED },
      ],
      { duration: 650, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "forwards" },
    );
    flip.onfinish = () => {
      // Commit the new spread while the finished flip still holds the leaf,
      // then snap it home in the same task: the held pose never paints with
      // new content, and the reset lands on identical pixels — no flicker.
      spreadRef.current = next;
      flushSync(() => {
        setSpread(next);
      });
      flip.cancel();
      leaf.style.zIndex = "";
      flippingRef.current = false;
    };
    flip.oncancel = () => {
      leaf.style.zIndex = "";
      flippingRef.current = false;
    };
  };

  const nudgeEnd = () => {
    const wrap = wrapRef.current;
    if (!wrap || window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      return;
    wrap.animate(
      [
        { transform: "translateX(0)" },
        { transform: "translateX(8px)" },
        { transform: "translateX(0)" },
      ],
      { duration: 200, easing: "ease-out" },
    );
  };

  const turnPage = (direction: 1 | -1, auto = false) => {
    if (flippingRef.current) return;
    if (!auto && autoTimerRef.current !== null) {
      window.clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
    const total = SPREADS.length;
    const current = spreadRef.current;
    if (current === CLOSED) {
      // The closed cover only opens forward; there is nothing behind it.
      if (direction !== 1) return;
      flipCover(0);
      return;
    }
    const next = current + direction;
    // Back past the first spread closes the passport onto its cover.
    if (next === CLOSED) {
      flipCover(CLOSED);
      return;
    }
    // Clamped at the end: no looping, just a nudge that says "that's all".
    if (next < 0 || next >= total) {
      nudgeEnd();
      return;
    }
    flipLeaf(next, direction);
  };
  useEffect(() => {
    turnRef.current = turnPage;
  });

  const handleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    turnPage(event.clientX < rect.left + rect.width / 2 ? -1 : 1);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      turnPage(1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      turnPage(-1);
    }
  };

  const total = SPREADS.length;
  const closed = spread === CLOSED;
  const current = closed ? null : SPREADS[spread];
  const previous = !closed && spread > 0 ? SPREADS[spread - 1] : null;
  const upcoming = !closed && spread + 1 < total ? SPREADS[spread + 1] : null;

  return (
    <span
      ref={flyRef}
      className="embassy-hero__passport-fly"
      style={{ opacity: 0 }}
    >
      <div
        ref={wrapRef}
        className="embassy-book3d"
        onClick={closed ? undefined : handleClick}
        onKeyDown={closed ? undefined : handleKeyDown}
        tabIndex={closed ? undefined : 0}
        role={closed ? undefined : "group"}
        aria-label={
          closed
            ? undefined
            : "Passport preview. Click the right side for the next page, the left side to go back."
        }
        title={closed ? undefined : "Click a side to turn the page"}
      >
        {closed || !current ? (
          <button
            type="button"
            className="embassy-book3d__closed"
            onClick={() => turnPage(1)}
            aria-label="Open the passport"
          >
            <Image
              src="/embassy-passport.png"
              alt="A pixel-art Hack Club Passport, closed"
              width={550}
              height={590}
              priority
            />
          </button>
        ) : (
          <div className="embassy-book3d__scene" aria-hidden="true">
            <div className="embassy-book3d__cover" />
            <div className="embassy-book3d__page embassy-book3d__page--left">
              {previous ? (
                previous.left.map((label) => (
                  <div key={label} className="embassy-book3d__placeholder">
                    {label}
                  </div>
                ))
              ) : (
                <div className="embassy-book3d__placeholder" />
              )}
            </div>
            <div className="embassy-book3d__page embassy-book3d__page--right">
              {upcoming ? (
                upcoming.right.map((label) => (
                  <div key={label} className="embassy-book3d__placeholder">
                    {label}
                  </div>
                ))
              ) : (
                <div className="embassy-book3d__placeholder" />
              )}
            </div>
            <div
              className="embassy-book3d__leaf embassy-book3d__leaf--left"
              ref={leafLRef}
            >
              <div className="embassy-book3d__face embassy-book3d__face--front embassy-book3d__sheet--left">
                {current.left.map((label) => (
                  <div key={label} className="embassy-book3d__placeholder">
                    {label}
                  </div>
                ))}
              </div>
              <div className="embassy-book3d__face embassy-book3d__face--back embassy-book3d__sheet--right">
                {previous ? (
                  previous.right.map((label) => (
                    <div key={label} className="embassy-book3d__placeholder">
                      {label}
                    </div>
                  ))
                ) : (
                  <div className="embassy-book3d__placeholder" />
                )}
              </div>
            </div>
            <div
              className="embassy-book3d__leaf embassy-book3d__leaf--right"
              ref={leafRRef}
            >
              <div className="embassy-book3d__face embassy-book3d__face--front embassy-book3d__sheet--right">
                {current.right.map((label) => (
                  <div key={label} className="embassy-book3d__placeholder">
                    {label}
                  </div>
                ))}
              </div>
              <div className="embassy-book3d__face embassy-book3d__face--back embassy-book3d__sheet--left">
                {upcoming ? (
                  upcoming.left.map((label) => (
                    <div key={label} className="embassy-book3d__placeholder">
                      {label}
                    </div>
                  ))
                ) : (
                  <div className="embassy-book3d__placeholder" />
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </span>
  );
}
