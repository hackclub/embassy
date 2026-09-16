"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/me", label: "Home" },
  { href: "/me/projects", label: "Projects" },
  { href: "/me/shop", label: "Shop" },
  { href: "/me/leaderboard", label: "Leaderboard" },
];

export default function MeTabs({
  tone = "void",
}: {
  tone?: "void" | "cream";
}) {
  const pathname = usePathname();

  const activeHref = TABS.find((tab) =>
    tab.href === "/me" ? pathname === "/me" : pathname.startsWith(tab.href),
  )?.href;

  return (
    <nav aria-label="Your account" className="mb-8">
      <ul
        className={`flex flex-wrap gap-1 border-b-2 pb-3 ${
          tone === "cream" ? "border-black/15" : "border-pix-ink/20"
        }`}
        role="list"
      >
        {TABS.map((tab) => {
          const active = tab.href === activeHref;
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className="pix-tab"
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
