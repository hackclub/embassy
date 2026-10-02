"use client";

import { usePathname } from "next/navigation";

export default function SiteMain({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  // Every page that renders the fixed header needs clearance for it.
  // --site-header-h is the measured height (see HeaderHeightProbe); the fallback
  // covers the first paint. `/` renders no header, so it opts out.
  const isLanding = pathname === "/";
  return (
    <main
      id="main-content"
      className={
        isLanding
          ? "flex-1 scroll-mt-14"
          : "flex-1 scroll-mt-14 pt-[var(--site-header-h,48px)]"
      }
    >
      {children}
    </main>
  );
}
