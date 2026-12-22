"use client";

import { usePathname } from "next/navigation";
import { isGuidesPath } from "./chromelessPaths";

export default function SiteHeaderGate({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  if (pathname.startsWith("/admin")) return null;
  if (pathname === "/") return null;
  if (isGuidesPath(pathname)) return null;
  if (pathname === "/welcome" || pathname.startsWith("/welcome/")) return null;
  if (/^\/me($|\/(projects$|(explore|shop|gift|referrals|settings)(\/|$)))/.test(pathname)) {
    return <div className="contents [&_#site-header]:absolute">{children}</div>;
  }
  return <>{children}</>;
}
