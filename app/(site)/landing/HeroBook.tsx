"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import Image from "next/image";

type StampArt = { src: string; alt: string };
type VisaPageData = { kicker: string; stamps: StampArt[]; foot: string };

const SPREADS: { left: VisaPageData; right: VisaPageData }[] = [
  {
    left: {
      kicker: "VISAS · ENTRY",
      stamps: [{ src: "/coral.png", alt: "Coral entry stamp" }],
      foot: "PG 01",
    },
    right: {
      kicker: "VISAS · ENTRY",
      stamps: [{ src: "/fallout_stamp.png", alt: "Fallout entry stamp" }],
      foot: "PG 02",
    },
  },
];

const FOLIO = "HC260117";

const CLOSED = -1;
const OPEN = 0;

const LEAF_R_REST = "perspective(1200px) rotateY(0deg)";
const LEAF_R_TURNED = "perspective(1200px) rotateY(180deg)";
const LEAF_L_REST = "perspective(1200px) rotateY(0deg)";
const LEAF_L_TURNED = "perspective(1200px) rotateY(-180deg)";

function VisaPage({ page, side }: { page: VisaPageData; side: "left" | "right" }) {
  return (
    <>
      <div className="embassy-book3d__visahead" aria-hidden="true">
        {page.kicker}
      </div>
      {page.stamps.map((stamp) => (
        <div
          key={stamp.src}
          className={`embassy-book3d__visastamp embassy-book3d__visastamp--${side}`}
        >
          <Image
            src={stamp.src}
            alt={stamp.alt}
            width={512}
            height={512}
            loading={side === "left" ? "eager" : "lazy"}
            decoding="async"
            draggable={false}
          />
        </div>
      ))}
      <div className="embassy-book3d__visarules" aria-hidden="true">
        <span />
        <span />
      </div>
      <div className="embassy-book3d__visafoot" aria-hidden="true">
        {page.foot}
      </div>
      <div
        className={`embassy-book3d__folio embassy-book3d__folio--${side}`}
        aria-hidden="true"
      >
        {FOLIO}
      </div>
    </>
  );
}

export default function HeroBook() {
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
  const spreadRef = useRef(OPEN);
  const [spread, setSpread] = useState(OPEN);

  const flipCover = (next: number) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      spreadRef.current = next;
      setSpread(next);
      return;
    }
    const opening = next !== CLOSED;
    if (opening) {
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
        spreadRef.current = next;
        flushSync(() => {
          setSpread(next);
        });
        anims.forEach((anim) => anim?.cancel());
        flippingRef.current = false;
      };
      const fallback = window.setTimeout(() => {
        if (coverLeafRef.current) commit();
      }, 1500);
      leafAnim.onfinish = commit;
      leafAnim.oncancel = () => {
        flippingRef.current = false;
      };
      return;
    }
    spreadRef.current = next;
    flushSync(() => {
      setSpread(next);
    });
    const leaf = coverLeafRef.current;
    const spreadEl = closedSpreadRef.current;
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
      spreadEl.animate([{ opacity: "1" }, { opacity: "0" }], {
        duration: 450,
        easing: "ease-in",
        fill: "forwards",
      }),
      leftPage.animate([{ opacity: "1" }, { opacity: "0" }], {
        duration: 150,
        easing: "ease-out",
        fill: "both",
      }),
      backEl.animate([{ opacity: "1" }, { opacity: "0" }], {
        duration: 300,
        delay: 120,
        easing: "ease-in",
        fill: "both",
      }),
      rightPage.animate(
        [
          { opacity: "1", transform: "scale(1)" },
          { opacity: "0", transform: "scale(0.96)" },
        ],
        {
          duration: 300,
          delay: 120,
          easing: "ease-in",
          fill: "both",
        },
      ),
    ];
    const [leafAnim] = anims;
    if (!leafAnim) {
      flippingRef.current = false;
      return;
    }
    leafAnim.onfinish = () => {
      anims.forEach((anim) => anim?.cancel());
      flippingRef.current = false;
    };
    leafAnim.oncancel = () => {
      flippingRef.current = false;
    };
  };

  const flipLeaf = (next: number, direction: 1 | -1) => {
    const leaf = direction === 1 ? leafRRef.current : leafLRef.current;
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !leaf
    ) {
      spreadRef.current = next;
      setSpread(next);
      return;
    }
    flippingRef.current = true;
    leaf.style.zIndex = "3";
    const flip = leaf.animate(
      [
        { transform: direction === 1 ? LEAF_R_REST : LEAF_L_REST },
        { transform: direction === 1 ? LEAF_R_TURNED : LEAF_L_TURNED },
      ],
      { duration: 650, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "forwards" },
    );
    flip.onfinish = () => {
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

  const turnPage = (direction: 1 | -1) => {
    if (flippingRef.current) return;
    const total = SPREADS.length;
    const current = spreadRef.current;
    if (current === CLOSED) {
      if (direction !== 1) return;
      flipCover(0);
      return;
    }
    const next = current + direction;
    if (next === CLOSED) {
      nudgeEnd();
      return;
    }
    if (next < 0 || next >= total) {
      nudgeEnd();
      return;
    }
    flipLeaf(next, direction);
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
    <span className="embassy-hero__passport-fly">
      <div
        ref={wrapRef}
        className="embassy-book3d"
        onKeyDown={closed ? undefined : handleKeyDown}
        tabIndex={closed ? undefined : 0}
        role={closed ? undefined : "group"}
        aria-label={
          closed ? undefined : "Passport preview, open on the visa pages."
        }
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
                  <VisaPage page={first.left} side="left" />
                ) : (
                  <div className="embassy-book3d__placeholder" />
                )}
              </div>
              <div
                ref={closedRightRef}
                className="embassy-book3d__page embassy-book3d__page--right"
              >
                {first ? (
                  <VisaPage page={first.right} side="right" />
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
                    <VisaPage page={first.left} side="left" />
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
                <VisaPage page={previous.left} side="left" />
              ) : (
                <div className="embassy-book3d__placeholder" />
              )}
            </div>
            <div className="embassy-book3d__page embassy-book3d__page--right">
              {upcoming ? (
                <VisaPage page={upcoming.right} side="right" />
              ) : (
                <div className="embassy-book3d__placeholder" />
              )}
            </div>
            <div
              className="embassy-book3d__leaf embassy-book3d__leaf--left"
              ref={leafLRef}
            >
              <div className="embassy-book3d__face embassy-book3d__face--front embassy-book3d__sheet--left">
                <VisaPage page={current.left} side="left" />
              </div>
              <div className="embassy-book3d__face embassy-book3d__face--back embassy-book3d__sheet--right">
                {previous ? (
                  <VisaPage page={previous.right} side="right" />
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
                <VisaPage page={current.right} side="right" />
              </div>
              <div className="embassy-book3d__face embassy-book3d__face--back embassy-book3d__sheet--left">
                {upcoming ? (
                  <VisaPage page={upcoming.left} side="left" />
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
