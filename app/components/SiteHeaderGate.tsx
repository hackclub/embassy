"use client";

import { usePathname } from "next/navigation";

export default function SiteHeaderGate({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  // The admin surface has its own chrome.
  if (pathname.startsWith("/admin")) return null;
  // The landing page has no navbar: the hero leads with the h1 and the "Start
  // now" CTA sits directly under it, so a fixed bar only competes with both.
  if (pathname === "/") return null;
  return <>{children}</>;
}

