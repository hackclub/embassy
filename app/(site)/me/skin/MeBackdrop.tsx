"use client";

import { usePathname } from "next/navigation";
import GliderHero from "./GliderHero";

const plainBackdrop = ["/me/shop", "/me/leaderboard"];
const gridBackdrop = ["/me/orders"];
const fullBleed = ["/me/orders"];

function matches(pathname: string, paths: string[]): boolean {
  return paths.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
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
  const contentClassName = matches(pathname, fullBleed)
    ? ""
    : "mx-auto max-w-7xl";

  if (matches(pathname, gridBackdrop)) {
    return (
      <section
        className={`relative isolate min-h-[calc(100vh-var(--site-header-h,80px))] overflow-hidden bg-white ${className ?? ""}`}
      >
        <div className="hero-grid" aria-hidden="true" />
        <div className={`relative z-10 ${contentClassName}`}>{children}</div>
      </section>
    );
  }

  if (matches(pathname, plainBackdrop)) {
    return (
      <section
        className={`relative isolate overflow-hidden bg-white ${className ?? ""}`}
      >
        <div className={`relative z-10 ${contentClassName}`}>{children}</div>
      </section>
    );
  }

  return (
    <GliderHero className={className} tone="govuk" dither={false}>
      <div className={contentClassName}>{children}</div>
    </GliderHero>
  );
}
