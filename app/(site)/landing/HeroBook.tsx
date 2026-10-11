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
/** Long enough for the fly-in (1400ms) to land, so the book opens at rest. */
const AUTO_OPEN_MS = 1700;

// The turning leaves rest flat; each flip swings one a full half-turn to the
// other side, where the pre-staged spread underneath makes the swap invisible.
const LEAF_R_REST = "perspective(1200px) rotateY(0deg)";
const LEAF_R_TURNED = "perspective(1200px) rotateY(180deg)";
const LEAF_L_REST = "perspective(1200px) rotateY(0deg)";
const LEAF_L_TURNED = "perspective(1200px) rotateY(-180deg)";

/**
 * Hero book: the closed passport cover, opening onto placeholder spreads.
 *
 * - On load the cover art (`/embassy-passport-straight.png`) is visible, then after
 *   ~1s it flips open to the first spread on its own.
 * - Clicking the right half flips forward; clicking the left half flips back.
 * - Flipping back from the first spread closes the passport again, showing
 *   the cover art. The last spread is the end: clicking right just nudges.
 *
 * Cover open/close swings the PNG cover leaf itself: the closed branch stages
 * the first spread underneath (hidden) with the cover art as a leaf on the
 * right half, hinged on its left edge at the book spine (centre). Opening
 * rotates it like a real front cover while the
 * spread fades up beneath it; closing swings it back over. The leaf's back
 * face is a full-cover-sized first page; the sweep runs the full 180° so
 * the cover lays flat open on the left before the swap.
 * Spread-to-spread turns reuse the two-leaf mechanism, with the neighbouring spreads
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
  const coverLeafRef = useRef<HTMLButtonElement>(null);
  const closedSpreadRef = useRef<HTMLDivElement>(null);
  const closedSceneRef = useRef<HTMLDivElement>(null);
  const closedBackRef = useRef<HTMLDivElement>(null);
  const closedLeftRef = useRef<HTMLDivElement>(null);
  const closedRightRef = useRef<HTMLDivElement>(null);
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
    // Reduced motion: swap instantly, no flip.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      spreadRef.current = next;
      setSpread(next);
      return;
    }
    const opening = next !== CLOSED;
    if (opening) {
      // The PNG leaf is hinged on its left edge and swings open like a real
      // front cover, all the way flat onto the left (−180°) where its back
      // face — a full-sized first page — lands exactly on the staged spread's
      // left page (same content), so the branch swap is invisible. The staged
      // pages reveal in turn: the right page as the cover lifts off it, the
      // left page as the cover unfolds flat onto the left.
      const leaf = coverLeafRef.current;
      const spreadEl = closedSpreadRef.current;
      const leftPage = closedLeftRef.current;
      const rightPage = closedRightRef.current;
      const wrap = wrapRef.current;
      if (!leaf || !spreadEl || !leftPage || !rightPage) {
        spreadRef.current = next;
        setSpread(next);
        return;
      }
      flippingRef.current = true;
      const img = leaf.querySelector("img");
      // The closed cover sits on the right half with its left edge (the hinge)
      // on the book spine at the scene centre. Measure any residual gap so
      // the pivot stays pinned to the spine through the swing; with the
      // hinge already centred this is ~0 and the cover rotates in place.
      const spineX = (wrap?.offsetWidth ?? leaf.offsetWidth * 2) / 2;
      const hingeToSpine = Math.max(0, spineX - leaf.offsetLeft);
      const anims: (Animation | undefined)[] = [
        leaf.animate(
          [
            { transform: "rotateY(0deg) translateX(0px)" },
            {
              transform: `rotateY(-180deg) translateX(${hingeToSpine}px)`,
            },
          ],
          {
            duration: 1100,
            easing: "cubic-bezier(0.4, 0, 0.2, 1)",
            fill: "forwards",
          },
        ),
        img?.animate(
          [
            {
              filter: "brightness(1)",
            },
            {
              filter: "brightness(0.55)",
            },
          ],
          { duration: 1100, easing: "ease-in-out", fill: "forwards" },
        ),
        spreadEl.animate([{ opacity: "0" }, { opacity: "1" }], {
          duration: 450,
          delay: 350,
          easing: "ease-out",
          fill: "forwards",
        }),
        rightPage.animate(
          [
            { opacity: "0", transform: "scale(0.94)" },
            { opacity: "1", transform: "scale(1)" },
          ],
          {
            duration: 350,
            delay: 350,
            easing: "cubic-bezier(0.16, 1, 0.3, 1)",
            fill: "forwards",
          },
        ),
        leftPage.animate(
          [
            { opacity: "0", transform: "scale(0.94)" },
            { opacity: "1", transform: "scale(1)" },
          ],
          {
            duration: 300,
            delay: 800,
            easing: "cubic-bezier(0.16, 1, 0.3, 1)",
            fill: "forwards",
          },
        ),
        wrap?.animate(
          [
            { transform: "rotate(-1.5deg) translateY(0)" },
            {
              transform: "rotate(-1.5deg) translateY(-8px)",
              offset: 0.4,
            },
            { transform: "rotate(-1.5deg) translateY(0)" },
          ],
          { duration: 1100, easing: "ease-in-out" },
        ),
      ];
      const [leafAnim] = anims;
      if (!leafAnim) {
        spreadRef.current = next;
        setSpread(next);
        flippingRef.current = false;
        return;
      }
      let committed = false;
      const commit = () => {
        if (committed) return;
        committed = true;
        window.clearTimeout(fallback);
        // Commit the first spread with the opened cover lying flat: its back
        // face shows the same first-page content as the staged left page
        // beneath it, then swap in the same task — identical pixels, no flicker.
        spreadRef.current = next;
        flushSync(() => {
          setSpread(next);
        });
        anims.forEach((anim) => anim?.cancel());
        flippingRef.current = false;
      };
      // Safety net: if the finish event is ever swallowed (tab throttle, Fast
      // Refresh remount mid-sweep), never leave the book stranded mid-pose.
      // Skipped when the leaf is gone (branch already swapped or unmounted).
      const fallback = window.setTimeout(() => {
        if (coverLeafRef.current) commit();
      }, 1500);
      leafAnim.onfinish = commit;
      leafAnim.oncancel = () => {
        flippingRef.current = false;
      };
      return;
    }
    // Closing: mount the closed branch (its spread starts visible, so the swap
    // from the open spread is invisible, with the cover leaf lying flat open
    // on the left), then swing the cover leaf back over while the staged
    // spread fades away underneath.
    spreadRef.current = next;
    flushSync(() => {
      setSpread(next);
    });
    const leaf = coverLeafRef.current;
    const spreadEl = closedSpreadRef.current;
    const sceneEl = closedSceneRef.current;
    const backEl = closedBackRef.current;
    const leftPage = closedLeftRef.current;
    const rightPage = closedRightRef.current;
    if (!leaf || !spreadEl || !backEl || !leftPage || !rightPage) return;
    flippingRef.current = true;
    const img = leaf.querySelector("img");
    const wrapEl = wrapRef.current;
    const spineX = (wrapEl?.offsetWidth ?? leaf.offsetWidth * 2) / 2;
    const hingeToSpine = Math.max(0, spineX - leaf.offsetLeft);
    const anims: (Animation | undefined)[] = [
      leaf.animate(
        [
          {
            transform: `rotateY(-180deg) translateX(${hingeToSpine}px)`,
          },
          { transform: "rotateY(0deg) translateX(0px)" },
        ],
        {
          duration: 750,
          easing: "cubic-bezier(0.4, 0, 0.2, 1)",
          fill: "forwards",
        },
      ),
      img?.animate(
        [
          {
            filter: "brightness(0.55)",
          },
          {
            filter: "brightness(1)",
          },
        ],
        { duration: 750, easing: "ease-in-out", fill: "forwards" },
      ),
      spreadEl.animate(
        [
          { opacity: "1" },
          { opacity: "1", offset: 0.9 },
          { opacity: "0" },
        ],
        { duration: 750, easing: "ease-in-out", fill: "forwards" },
      ),
      // Left page vanishes immediately as the cover lifts off it; the right
      // page stays until the cover swings shut over it, then fades with the
      // backing so nothing is ever exposed.
      leftPage.animate([{ opacity: "1" }, { opacity: "0" }], {
        duration: 200,
        easing: "ease-out",
        fill: "both",
      }),
      backEl.animate(
        [
          { opacity: "1" },
          { opacity: "1", offset: 0.5 },
          { opacity: "0" },
        ],
        {
          duration: 400,
          delay: 350,
          easing: "ease-in-out",
          fill: "both",
        },
      ),
      rightPage.animate(
        [
          { opacity: "1", transform: "scale(1)" },
          { opacity: "1", transform: "scale(1)", offset: 0.5 },
          { opacity: "0", transform: "scale(0.96)" },
        ],
        {
          duration: 400,
          delay: 350,
          easing: "ease-in-out",
          fill: "both",
        },
      ),
    ];
    // Kill the book shadow the instant the close starts so the shrinking
    // book never sits on a full-spread shadow; it comes back when the cover
    // lands. Plain style swap, no transition: instant cut both ways.
    const scene: HTMLDivElement | null =
      sceneEl ??
      (leaf.closest(".embassy-book3d__scene") as HTMLDivElement | null);
    if (scene) {
      scene.style.filter = "none";
    }
    const [leafAnim] = anims;
    if (!leafAnim) {
      flippingRef.current = false;
      return;
    }
    leafAnim.onfinish = () => {
      if (scene) scene.style.filter = "";
      anims.forEach((anim) => anim?.cancel());
      flippingRef.current = false;
    };
    leafAnim.oncancel = () => {
      if (scene) scene.style.filter = "";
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
  const first = SPREADS[0];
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
          <div
            ref={closedSceneRef}
            className="embassy-book3d__scene embassy-book3d__scene--closed"
          >
            <div
              ref={closedSpreadRef}
              className="embassy-book3d__closedspread"
              aria-hidden="true"
            >
              <div ref={closedBackRef} className="embassy-book3d__cover" />
              <div
                ref={closedLeftRef}
                className="embassy-book3d__page embassy-book3d__page--left"
              >
                {first ? (
                  first.left.map((label) => (
                    <div key={label} className="embassy-book3d__placeholder">
                      {label}
                    </div>
                  ))
                ) : (
                  <div className="embassy-book3d__placeholder" />
                )}
              </div>
              <div
                ref={closedRightRef}
                className="embassy-book3d__page embassy-book3d__page--right"
              >
                {first ? (
                  first.right.map((label) => (
                    <div key={label} className="embassy-book3d__placeholder">
                      {label}
                    </div>
                  ))
                ) : (
                  <div className="embassy-book3d__placeholder" />
                )}
              </div>
            </div>
            <div className="embassy-book3d__coverwrap">
              <button
                ref={coverLeafRef}
                type="button"
                className="embassy-book3d__coverleaf"
                onClick={() => turnPage(1)}
                aria-label="Open the passport"
              >
                <span className="embassy-book3d__coverface embassy-book3d__coverface--front">
                  <Image
                    src="/embassy-passport-straight.png"
                    alt="A pixel-art Hack Club Passport, closed"
                    width={550}
                    height={590}
                    priority
                  />
                </span>
                <span
                  className="embassy-book3d__coverface embassy-book3d__coverface--back"
                  aria-hidden="true"
                >
                  {first ? (
                    first.left.map((label) => (
                      <div key={label} className="embassy-book3d__placeholder">
                        {label}
                      </div>
                    ))
                  ) : (
                    <div className="embassy-book3d__placeholder" />
                  )}
                </span>
              </button>
            </div>
          </div>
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
