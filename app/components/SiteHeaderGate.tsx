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
  // The landing page used to hide the header entirely, which left the logo
  // intro handing off to nothing. It renders now, and HeaderNav keeps the links
  // off /me.
  return <>{children}</>;
}

