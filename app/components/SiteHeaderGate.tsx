"use client";

import { usePathname } from "next/navigation";

export default function SiteHeaderGate({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  if (pathname.startsWith("/admin")) return null;
  // Landing rework: hide header on `/` for now.
  if (pathname === "/") return null;
  return <>{children}</>;
}

