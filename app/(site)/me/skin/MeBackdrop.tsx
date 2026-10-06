"use client";

import { usePathname } from "next/navigation";
import GliderHero from "./GliderHero";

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
