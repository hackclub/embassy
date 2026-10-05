"use client";

import { usePathname } from "next/navigation";

export default function SiteMain({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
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
