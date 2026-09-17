import Link from "next/link";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import HeaderBehavior from "./HeaderBehavior";

type NavLink = { label: string; href: string; external?: boolean };

function linkClasses() {
  return "nav-link text-base text-black tracking-wide font-semibold";
}

export default async function Header() {
  const user = await getCurrentUserWithRole();
  const isAdmin = user ? hasRole(user.role, "ADMIN") : false;
  const canUseDashboard = user ? hasRole(user.role, "ORGANIZER") : false;

  const links: NavLink[] = [
    ...(user ? [{ label: "ME", href: "/me" } satisfies NavLink] : []),
    ...(canUseDashboard
      ? [{ label: "DASHBOARD", href: "/dashboard" } satisfies NavLink]
      : []),
    ...(isAdmin ? [{ label: "ADMIN", href: "/admin" } satisfies NavLink] : []),
    { label: "CONTACT US", href: "mailto:passports@hackclub.com" },
  ];

  return (
    <>
      <header
        id="site-header"
        className="fixed top-0 left-0 right-0 z-30 px-6 py-5 md:px-8 md:py-6 font-inconsolata"
      >
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="header-glider text-black inline-flex items-center transition-opacity hover:opacity-70"
            aria-label="Home"
          >
            <svg
              className="h-8 w-8"
              viewBox="0 0 1815 1816"
              fill="currentColor"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                fillRule="evenodd"
                clipRule="evenodd"
                d="M723.58 1458.25H357.555V1092.02H723.58V1458.25ZM1089.6 725.795H1455.63V1458.25H1089.6V1092.02H723.58V359.568H1089.6V725.795Z"
              ></path>
            </svg>
          </Link>

          <nav className="hidden md:flex gap-8 header-links">
            {links.map((link) =>
              link.external || link.href.startsWith("mailto:") ? (
                <a
                  key={link.label}
                  href={link.href}
                  {...(link.external
                    ? { target: "_blank", rel: "noopener noreferrer" }
                    : {})}
                  className={linkClasses()}
                >
                  {link.label}
                </a>
              ) : (
                <Link key={link.label} href={link.href} className={linkClasses()}>
                  {link.label}
                </Link>
              ),
            )}
          </nav>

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
        </div>
      </header>
      <div
        id="mobile-menu"
        className="mobile-menu fixed inset-0 z-20 bg-black font-inconsolata"
        aria-hidden="true"
        role="dialog"
        aria-label="Main menu"
      >
        <nav className="mobile-menu__nav flex flex-col justify-center min-h-full px-8 py-24 gap-6">
          {links.map((link) =>
            link.external || link.href.startsWith("mailto:") ? (
              <a
                key={link.label}
                href={link.href}
                {...(link.external
                  ? { target: "_blank", rel: "noopener noreferrer" }
                  : {})}
                className="mobile-menu__link"
              >
                {link.label}
              </a>
            ) : (
              <Link
                key={link.label}
                href={link.href}
                className="mobile-menu__link"
              >
                {link.label}
              </Link>
            ),
          )}
        </nav>
      </div>
      <HeaderBehavior />
    </>
  );
}
