"use client";

import { usePathname } from "next/navigation";

export default function SiteMain({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const isLanding = pathname === "/";
  // /welcome renders without the site header (see SiteHeaderGate), so it
  // needs no clearance for it — otherwise a body-background band sits above
  // the page's own background.
  const isChromeless =
    isLanding || pathname === "/welcome" || pathname.startsWith("/welcome/");
  return (
    <main
      id="main-content"
      className={
        isChromeless
          ? "flex-1 scroll-mt-14"
          : "flex-1 scroll-mt-14 pt-[var(--site-header-h,80px)]"
      }
    >
      {children}
    </main>
  );
}
