"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavLink = { label: string; href: string; external?: boolean };

function linkClasses() {
  return "nav-link text-base text-black tracking-wide font-semibold";
}

function NavItems({ links, className }: { links: NavLink[]; className: string }) {
  return (
    <nav className={className}>
      {links.map((link) =>
        link.external || link.href.startsWith("mailto:") ? (
          <a
            key={link.label}
            href={link.href}
            {...(link.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
            className={className.includes("mobile-menu") ? "mobile-menu__link" : linkClasses()}
          >
            {link.label}
          </a>
        ) : (
          <Link
            key={link.label}
            href={link.href}
            className={className.includes("mobile-menu") ? "mobile-menu__link" : linkClasses()}
          >
            {link.label}
          </Link>
        ),
      )}
    </nav>
  );
}

export default function HeaderNav({ links }: { links: NavLink[] }) {
  const pathname = usePathname() ?? "";
  if (pathname.startsWith("/me")) return null;
  return (
    <>
      <NavItems links={links} className="hidden md:flex gap-8 header-links" />
      <button
        type="button"
        id="menu-toggle"
        className="mobile-menu-btn md:hidden ml-auto flex flex-col justify-center items-center w-10 h-10 gap-1.5 rounded-sm bg-govuk-white text-govuk-black aria-expanded:bg-black aria-expanded:text-white focus:outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-current"
        aria-expanded="false"
        aria-label="Open menu"
        aria-controls="mobile-menu"
      >
        <span className="mobile-menu-btn__line" aria-hidden="true"></span>
        <span className="mobile-menu-btn__line" aria-hidden="true"></span>
        <span className="mobile-menu-btn__line" aria-hidden="true"></span>
      </button>
      <div
        id="mobile-menu"
        className="mobile-menu fixed inset-0 z-20 bg-black font-inconsolata"
        aria-hidden="true"
        role="dialog"
        aria-label="Main menu"
      >
        <NavItems
          links={links}
          className="mobile-menu__nav flex flex-col justify-center min-h-full px-8 py-24 gap-6"
        />
      </div>
    </>
  );
}
