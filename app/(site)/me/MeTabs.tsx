"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

const TABS = [
  { href: "/me", label: "Home" },
  { href: "/me/projects", label: "Projects" },
  { href: "/me/explore", label: "Explore" },
  { href: "/me/shop", label: "Shop" },
  { href: "/me/orders", label: "Orders" },
  { href: "/me/leaderboard", label: "Leaderboard" },
  { href: "/me/referrals", label: "Refer" },
];

const persisted: { index: number; left: number; width: number } = {
  index: -1,
  left: 0,
  width: 0,
};

let trailSeq = 0;

function springEasing(backward: boolean): string {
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

export default function MeTabs({
  tone = "void",
  trailing,
}: {
  tone?: "void" | "cream";
  trailing?: React.ReactNode;
}) {
  const pathname = usePathname();
  const cream = tone === "cream";

  const activeHref = TABS.find((tab) =>
    tab.href === "/me" ? pathname === "/me" : pathname.startsWith(tab.href),
  )?.href;
  const activeIndex = TABS.findIndex((tab) => tab.href === activeHref);

  const listRef = useRef<HTMLUListElement>(null);

  const [bar, setBar] = useState<{ left: number; width: number } | null>(() =>
    persisted.index >= 0 ? { left: persisted.left, width: persisted.width } : null,
  );
  const [backward] = useState(
    () => persisted.index >= 0 && activeIndex < persisted.index,
  );
  const [armed, setArmed] = useState(() => persisted.index < 0);
  const [trail, setTrail] = useState<Fragment[]>([]);
  const reduced = useRef(false);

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
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          setBar(next);
          setArmed(true);
        }),
      );
    };

    place(persisted.index >= 0 && persisted.index !== activeIndex);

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
      setBar((prev) => (prev ? { ...prev, width: settled.width } : prev));
    });
    ro.observe(ul);
    return () => ro.disconnect();
  }, [activeIndex]);

  useLayoutEffect(() => {
    if (!bar) return;
    const from = origin.current?.left;
    const to = bar.left;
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
    const span = to - from;
    const count = Math.min(9, Math.max(3, Math.round(Math.abs(span) / 14)));
    setTrail(
      Array.from({ length: count }, (_, i) => ({
        id: trailSeq++,
        left: from + (span * (i + 1)) / (count + 1),
        height: i % 3 === 0 ? 6 : 3,
        delay: i * 26,
      })),
    );
  }, [bar, activeIndex]);

  useEffect(() => {
    if (trail.length === 0) return;
    const t = setTimeout(() => setTrail([]), 420);
    return () => clearTimeout(t);
  }, [trail]);

  return (
    <nav
      aria-label="Your account"
      className={`mb-8 ${cream ? "me-tabs flex items-center gap-3" : ""}`}
    >
      <ul
        ref={listRef}
        className={`relative flex flex-wrap ${
          cream ? "gap-3 pb-6" : "gap-1 border-b border-govuk-grey-2 pb-3"
        }`}
        role="list"
      >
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
                className={`pix-tab flex! min-h-11 items-center${
                  active ? " pix-tab-active" : ""
                }`}
                data-pixel-wash="on"
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
      {trailing}
    </nav>
  );
}
