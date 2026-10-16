"use client";

import { usePathname } from "next/navigation";

export default function SiteMain({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const isLanding = pathname === "/";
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
