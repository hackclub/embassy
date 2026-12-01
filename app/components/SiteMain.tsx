"use client";

import { usePathname } from "next/navigation";
import { isGuidesPath } from "./chromelessPaths";

export default function SiteMain({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const isLanding = pathname === "/";
  const isChromeless =
    isLanding ||
    pathname === "/welcome" ||
    pathname.startsWith("/welcome/") ||
    isGuidesPath(pathname);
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
