"use client";

import { usePathname } from "next/navigation";
import GliderHero from "./GliderHero";

/**
 * Routes that opt out of the green glider animation. Shop and Leaderboard are
 * short utility pages where the backdrop reads as decoration, and its GOV.UK
 * green competes with the footer's.
 */
const PLAIN_BACKDROP = ["/me/shop", "/me/leaderboard"];

function wantsPlainBackdrop(pathname: string): boolean {
  return PLAIN_BACKDROP.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
}

export default function MeBackdrop({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const pathname = usePathname() ?? "";

  if (wantsPlainBackdrop(pathname)) {
    // Same shell and spacing, minus the canvas and the recoloured band.
    return (
      <section className={`relative isolate overflow-hidden bg-white ${className ?? ""}`}>
        <div className="relative z-10">{children}</div>
      </section>
    );
  }

  return (
    <GliderHero className={className} tone="govuk" dither={false}>
      {children}
    </GliderHero>
  );
}
