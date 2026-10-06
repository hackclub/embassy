"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

const SPREADS: { left: [string, string]; right: [string, string] }[] = [
  { left: ["image 1", "image 2"], right: ["image 3", "image 4"] },
  { left: ["image 5", "image 6"], right: ["image 7", "image 8"] },
  { left: ["image 9", "image 10"], right: ["image 11", "image 12"] },
];

// The turning leaves rest flat; each flip swings one a full half-turn to the
// other side, where the pre-staged spread underneath makes the swap invisible.
const LEAF_R_REST = "perspective(1200px) rotateY(0deg)";
const LEAF_R_TURNED = "perspective(1200px) rotateY(180deg)";
const LEAF_L_REST = "perspective(1200px) rotateY(0deg)";
const LEAF_L_TURNED = "perspective(1200px) rotateY(-180deg)";

/**
 * Hero book: a flat open book standing in for the final artwork.
 * Blank pages with dashed placeholder boxes ("image 1", "image 2", …)
 * so real art can drop in later without changing the layout.
 *
 * Clicking the right side flips a leaf forward to the next
 * spread; clicking the left side flips one back. The
 * neighbouring spreads are pre-staged underneath, so each swap is seamless,
 * looping around at either end. Mouse-only on purpose: no keyboard control.
 *
 * The fly-in on page load is the same motion HeroPassportIntro used: the book
 * starts at the centre of the viewport, slightly enlarged, and travels to its
 * natural spot in the hero art column.
 */
export default function HeroBook() {
  const ref = useRef<HTMLSpanElement>(null);
  const leafLRef = useRef<HTMLDivElement>(null);
  const leafRRef = useRef<HTMLDivElement>(null);
  const flippingRef = useRef(false);
  const spreadRef = useRef(0);
  const [spread, setSpread] = useState(0);

  useEffect(() => {
    const el = ref.current;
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

  const turnPage = (direction: 1 | -1) => {
    if (flippingRef.current) return;
    const total = SPREADS.length;
    const next = (spreadRef.current + direction + total) % total;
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

  const handleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    turnPage(event.clientX < rect.left + rect.width / 2 ? -1 : 1);
  };

  const total = SPREADS.length;
  const current = SPREADS[spread];
  const previous = SPREADS[(spread + total - 1) % total];
  const upcoming = SPREADS[(spread + 1) % total];

  return (
    <span
      ref={ref}
      className="embassy-hero__passport-fly"
      style={{ opacity: 0 }}
    >
      <div
        className="embassy-book3d"
        onClick={handleClick}
        title="Click a side to turn the page"
      >
        <div className="embassy-book3d__scene" aria-hidden="true">
          <div className="embassy-book3d__cover" />
          <div className="embassy-book3d__page embassy-book3d__page--left">
            {previous.left.map((label) => (
              <div key={label} className="embassy-book3d__placeholder">
                {label}
              </div>
            ))}
          </div>
          <div className="embassy-book3d__page embassy-book3d__page--right">
            {upcoming.right.map((label) => (
              <div key={label} className="embassy-book3d__placeholder">
                {label}
              </div>
            ))}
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
              {previous.right.map((label) => (
                <div key={label} className="embassy-book3d__placeholder">
                  {label}
                </div>
              ))}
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
              {upcoming.left.map((label) => (
                <div key={label} className="embassy-book3d__placeholder">
                  {label}
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="embassy-book3d__hint" aria-hidden="true">
          click to flip
        </div>
      </div>
    </span>
  );
}
