"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

const TABS = [
  { href: "/me", label: "Home" },
  { href: "/me/shop", label: "Shop" },
  { href: "/me/leaderboard", label: "Leaderboard" },
];

/**
 * Where the marker was last left, and on which tab. Each /me page mounts its own
 * copy of this component, so a remount would start from "no position" and the
 * marker would teleport. Module scope outlives client-side navigations.
 */
const persisted: { index: number; left: number; width: number } = {
  index: -1,
  left: 0,
  width: 0,
};

let trailSeq = 0;

/**
 * Damped spring as a CSS `linear()` easing. A cubic-bezier cannot overshoot
 * (output is clamped to 0..1), so the settle needed a spring. Normalised so the
 * last sample is exactly 1, else the marker stops short at a sub-pixel offset.
 */
function springEasing(backward: boolean): string {
  // Backwards travel is a shorter hop, so it gets a stiffer spring: overshoot
  // proportional to distance is what sells the direction.
  const zeta = backward ? 0.72 : 0.58;
  const omega = backward ? 11 : 9.5;
  const samples = 30;
  const wd = omega * Math.sqrt(1 - zeta * zeta);
  const points: number[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    points.push(
      1 -
        Math.exp(-zeta * omega * t) *
          (Math.cos(wd * t) + ((zeta * omega) / wd) * Math.sin(wd * t)),
    );
  }
  const end = points[points.length - 1] || 1;
  return `linear(${points.map((p) => (p / end).toFixed(4)).join(",")})`;
}

const EASE_FORWARD = springEasing(false);
const EASE_BACKWARD = springEasing(true);

type Fragment = {
  id: number;
  left: number;
  height: number;
  delay: number;
};

export default function MeTabs({ tone = "void" }: { tone?: "void" | "cream" }) {
  const pathname = usePathname();
  const cream = tone === "cream";

  const activeHref = TABS.find((tab) =>
    tab.href === "/me" ? pathname === "/me" : pathname.startsWith(tab.href),
  )?.href;
  const activeIndex = TABS.findIndex((tab) => tab.href === activeHref);

  const listRef = useRef<HTMLUListElement>(null);

  // Seed from the last mount's resting place so the first paint after a
  // navigation is already there.
  const [bar, setBar] = useState<{ left: number; width: number } | null>(() =>
    persisted.index >= 0 ? { left: persisted.left, width: persisted.width } : null,
  );
  const [backward, setBackward] = useState(
    () => persisted.index >= 0 && activeIndex < persisted.index,
  );
  // First placement must not animate: on a cold load there is no "from", and
  // transitioning from 0 would slide the marker in from the left edge.
  const [armed, setArmed] = useState(() => persisted.index < 0);
  const [trail, setTrail] = useState<Fragment[]>([]);
  const reduced = useRef(false);

  // Where the marker sat before this move, captured at mount. Cannot be read back
  // from `persisted`: the ResizeObserver writes the new position as soon as it
  // is attached, so every trail fragment would collapse to a single point.
  const origin = useRef<{ left: number; width: number } | null>(
    persisted.index >= 0 ? { left: persisted.left, width: persisted.width } : null,
  );
  const lastTrailLeft = useRef<number | null>(null);

  useEffect(() => {
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  useLayoutEffect(() => {
    const ul = listRef.current;
    if (!ul || activeIndex < 0) return;

    const measure = () => {
      const tab = ul.querySelector<HTMLElement>(`[data-tab="${activeIndex}"]`);
      return tab ? { left: tab.offsetLeft, width: tab.offsetWidth } : null;
    };

    const place = (animate: boolean) => {
      const next = measure();
      if (!next) return;
      if (!animate || reduced.current) {
        setBar(next);
        setArmed(true);
        return;
      }
      // Two frames: paint the old position first, then move. Changing it in the same
      // frame skips the transition, there'd be no painted "from" state.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          setBar(next);
          setArmed(true);
        }),
      );
    };

    place(persisted.index >= 0 && persisted.index !== activeIndex);

    // Tab widths come from the loaded font, so the first measure can be taken
    // against the fallback face and land the marker in the wrong place.
    document.fonts?.ready
      .then(() => {
        const settled = measure();
        if (settled) {
          persisted.left = settled.left;
          persisted.width = settled.width;
        }
      })
      .catch(() => undefined);

    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const settled = measure();
      if (!settled) return;
      persisted.left = settled.left;
      persisted.width = settled.width;
      // Widths only — never the animated left, or a resize mid-travel would
      // yank the marker back to its origin.
      setBar((prev) => (prev ? { ...prev, width: settled.width } : prev));
    });
    ro.observe(ul);
    return () => ro.disconnect();
  }, [activeIndex]);

  // Shed the pixel trail along the path just travelled.
  useLayoutEffect(() => {
    if (!bar) return;
    const from = origin.current?.left;
    const to = bar.left;
    // Only a real change of position sheds a trail. This effect also fires on
    // width-only ResizeObserver changes, which would make the marker fizz on reflow.
    if (from === undefined || from === to || lastTrailLeft.current === to) {
      persisted.index = activeIndex;
      persisted.left = to;
      persisted.width = bar.width;
      return;
    }
    lastTrailLeft.current = to;
    origin.current = null;
    persisted.index = activeIndex;
    persisted.left = to;
    persisted.width = bar.width;

    if (reduced.current) {
      setTrail([]);
      return;
    }
    // The marker moves toward `to`, so the trail sits on the side it came from.
    const span = to - from;
    const count = Math.min(9, Math.max(3, Math.round(Math.abs(span) / 14)));
    setTrail(
      Array.from({ length: count }, (_, i) => ({
        id: trailSeq++,
        left: from + (span * (i + 1)) / (count + 1),
        // Two discrete heights rather than random ones: a dither is a pattern of
        // steps, and continuous variation reads as a smear instead.
        height: i % 3 === 0 ? 6 : 3,
        delay: i * 26,
      })),
    );
  }, [bar, activeIndex]);

  // Fragments are gone quickly — they are a motion cue, not a trail to study.
  useEffect(() => {
    if (trail.length === 0) return;
    const t = setTimeout(() => setTrail([]), 420);
    return () => clearTimeout(t);
  }, [trail]);

  return (
    <nav aria-label="Your account" className={`mb-8 ${cream ? "me-tabs" : ""}`}>
      <ul
        ref={listRef}
        className={`relative flex flex-wrap ${
          // The cream tone carries the travelling marker, which sits in this
          // padding, so it needs room for the bar plus a gap before the labels.
          cream ? "gap-3 pb-6" : "gap-1 border-b-2 border-pix-ink/20 pb-3"
        }`}
        role="list"
      >
        {/* Decorative duplicates of state already exposed via aria-current. */}
        {cream && (
          <>
            {trail.map((f) => (
              <span
                key={f.id}
                aria-hidden="true"
                className="me-tabs__trail"
                style={{
                  left: `${f.left}px`,
                  height: `${f.height}px`,
                  animationDelay: `${f.delay}ms`,
                }}
              />
            ))}
            {bar && (
              <span
                aria-hidden="true"
                className="me-tabs__indicator"
                data-armed={armed ? "true" : "false"}
                style={{
                  width: `${bar.width}px`,
                  transform: `translateX(${bar.left}px)`,
                  transitionTimingFunction: backward ? EASE_BACKWARD : EASE_FORWARD,
                }}
              />
            )}
          </>
        )}
        {TABS.map((tab, i) => {
          const active = tab.href === activeHref;
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                data-tab={i}
                aria-current={active ? "page" : undefined}
                className={`pix-tab${active ? " pix-tab-active" : ""}`}
                data-pixel-wash="on"
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
