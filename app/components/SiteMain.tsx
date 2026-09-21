"use client";

import { usePathname } from "next/navigation";

export default function SiteMain({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  // Landing rework: header is hidden on `/`, so drop its clearance padding there.
  const isLanding = pathname === "/";
  return (
    <main
      id="main-content"
      className={
        isLanding
          ? "flex-1 scroll-mt-14"
          : "flex-1 scroll-mt-14 pt-[72px] md:pt-[80px]"
      }
    >
      {children}
    </main>
  );
}
