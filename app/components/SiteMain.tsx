"use client";

import { usePathname } from "next/navigation";

export default function SiteMain({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  // Every page that renders the fixed header needs clearance for it —
  // --site-header-h is the header's measured height (see HeaderHeightProbe); the
  // fallback only covers the first paint, before the probe runs. `/` renders no
  // header at all, so it opts out and starts at the very top of the page.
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
