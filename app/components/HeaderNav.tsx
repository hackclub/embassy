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

/**
 * The site navigation, shown on the marketing side of the site only.
 *
 * `/me` is the maker's own app rather than a page of the site, and the nav only
 * competed with the tabs and the boarding passes there — "ME" in particular
 * linked to the page you were already on. The header itself stays on `/me`, so
 * the logo, the intro handoff and the --site-header-h clearance are unaffected;
 * only the links are scoped away.
 */
export default function HeaderNav({ links }: { links: NavLink[] }) {
  const pathname = usePathname() ?? "";
  if (pathname.startsWith("/me")) return null;
  return (
    <>
      <NavItems links={links} className="hidden md:flex gap-8 header-links" />
      {/* The toggle lives here, not in the header, so it can never outlive the
          menu it controls — on /me it would otherwise be a button pointing at an
          aria-controls target that isn't rendered. */}
      <button
        type="button"
        id="menu-toggle"
        className="mobile-menu-btn md:hidden ml-auto flex flex-col justify-center items-center w-10 h-10 gap-1.5 text-black focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-black"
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
