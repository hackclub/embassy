"use client";

import { useRef, useState } from "react";

/**
 * Stamp-the-button CTA. Hover arms a rotated APPROVED outline; press slams
 * it down with a shake. Navigation is never blocked — the link works as
 * normal. Reduced-motion renders a plain link with no stamp flight.
 */
export default function StampButton({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  const [hover, setHover] = useState(false);
  const [slam, setSlam] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fire = () => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setSlam(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setSlam(false), 550);
  };

  return (
    <a
      href={href}
      className={`start-now start-now--green embassy-stamp-btn${hover ? " is-hover" : ""}${slam ? " is-slammed" : ""}`}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      onMouseDown={fire}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") fire();
      }}
    >
      <span className="embassy-stamp-btn__label">{children}</span>
      <span className="embassy-stamp" aria-hidden="true">
        Approved
      </span>
    </a>
  );
}
