"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";

const tabs = [
  { href: "/me", label: "Home" },
  { href: "/me/projects", label: "Projects" },
  { href: "/me/explore", label: "Explore" },
  { href: "/me/shop", label: "Shop" },
  { href: "/me/leaderboard", label: "Leaderboard" },
  { href: "/me/referrals", label: "Refer" },
];

const settingsHref = "/me/settings";

type Bar = { left: number; width: number };

// every page renders its own nav, so the last position has to outlive the component
let lastBar: Bar | null = null;

function springEasing(backward: boolean): string {
  const damping = backward ? 0.72 : 0.58;
  const speed = backward ? 11 : 9.5;
  const samples = 30;
  const wave = speed * Math.sqrt(1 - damping * damping);
  const points = Array.from({ length: samples + 1 }, (_, index) => {
    const time = index / samples;
    return (
      1 -
      Math.exp(-damping * speed * time) *
        (Math.cos(wave * time) + ((damping * speed) / wave) * Math.sin(wave * time))
    );
  });
  const end = points[points.length - 1] || 1;
  return `linear(${points.map((point) => (point / end).toFixed(4)).join(",")})`;
}

const easeForward = springEasing(false);
const easeBackward = springEasing(true);

function activeHrefFor(pathname: string): string | undefined {
  if (pathname === "/me") return "/me";
  if (pathname.startsWith(settingsHref)) return settingsHref;
  const path = /^\/me\/gift(\/|$)/.test(pathname) ? "/me/shop" : pathname;
  return tabs.find((tab) => tab.href !== "/me" && path.startsWith(tab.href))?.href;
}

function measureActive(nav: HTMLElement, list: HTMLElement): Bar | null {
  const active = nav.querySelector<HTMLElement>('[aria-current="page"]');
  if (!active) return null;
  const navLeft = nav.getBoundingClientRect().left;
  const box = active.getBoundingClientRect();
  if (!list.contains(active)) return { left: box.left - navLeft, width: box.width };
  // on phones the list scrolls, so keep the bar inside the part you can see
  const visible = list.getBoundingClientRect();
  const left = Math.max(box.left, visible.left);
  const right = Math.min(box.right, visible.right);
  return { left: left - navLeft, width: Math.max(0, right - left) };
}

function revealActive(list: HTMLElement) {
  const active = list.querySelector<HTMLElement>('[aria-current="page"]');
  if (!active) return;
  const box = active.getBoundingClientRect();
  const visible = list.getBoundingClientRect();
  if (box.right > visible.right) list.scrollLeft += box.right - visible.right;
  else if (box.left < visible.left) list.scrollLeft -= visible.left - box.left;
}

export default function MeTabs({
  adminLink,
  avatar,
}: {
  adminLink?: React.ReactNode;
  avatar?: React.ReactNode;
}) {
  const activeHref = activeHrefFor(usePathname());
  const navRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [bar, setBar] = useState<Bar | null>(() => lastBar);
  const [backward, setBackward] = useState(false);
  const [armed, setArmed] = useState(false);

  useLayoutEffect(() => {
    const nav = navRef.current;
    const list = listRef.current;
    if (!nav || !list) return;

    const place = (animate: boolean) => {
      const next = measureActive(nav, list);
      setArmed(animate);
      if (next && lastBar) setBackward(next.left < lastBar.left);
      if (next) lastBar = next;
      setBar(next);
    };

    revealActive(list);
    let frame = 0;
    if (lastBar) {
      // paint once at the old spot so there is something to slide from
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => place(true));
      });
    } else {
      place(false);
    }

    const follow = () => {
      const next = measureActive(nav, list);
      const moved =
        next && lastBar && (next.left !== lastBar.left || next.width !== lastBar.width);
      if (moved) place(false);
    };
    list.addEventListener("scroll", follow, { passive: true });
    let sized = false;
    const observer = new ResizeObserver(() => {
      // the first call only reports the starting size and would cut the slide short
      if (sized) follow();
      sized = true;
    });
    observer.observe(list);
    return () => {
      cancelAnimationFrame(frame);
      list.removeEventListener("scroll", follow);
      observer.disconnect();
    };
  }, [activeHref]);

  return (
    <nav
      ref={navRef}
      aria-label="Your account"
      className="me-tabs relative mb-8 flex items-center gap-3"
    >
      {bar && (
        <span
          aria-hidden="true"
          className="me-tabs__indicator"
          data-armed={armed}
          style={{
            width: `${bar.width}px`,
            transform: `translateX(${bar.left}px)`,
            transitionTimingFunction: backward ? easeBackward : easeForward,
          }}
        />
      )}
      <ul ref={listRef} className="relative flex" role="list">
        {tabs.map((tab) => {
          const active = tab.href === activeHref;
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={`pix-tab flex! min-h-11 items-center${active ? " pix-tab-active" : ""}`}
                data-pixel-wash="on"
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
      {adminLink && <div className="relative z-1 flex shrink-0">{adminLink}</div>}
      {avatar && (
        <Link
          href={settingsHref}
          aria-label="Settings"
          aria-current={activeHref === settingsHref ? "page" : undefined}
          className="relative z-1 flex h-11 w-13 shrink-0 items-center justify-center rounded-[0.625rem] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue"
        >
          {avatar}
        </Link>
      )}
    </nav>
  );
}
