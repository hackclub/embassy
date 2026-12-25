import IntentLink from "./IntentLink";
import Image from "next/image";
import { getCurrentUserWithRole, hasRole } from "@/lib/org";
import HeaderBehavior from "./HeaderBehavior";
import HeaderNav, { type NavLink } from "./HeaderNav";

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
    { label: "GUIDES", href: "/guides" },
    { label: "CONTACT US", href: "mailto:passports@hackclub.com" },
    ...(user ? [{ label: "LOG OUT", href: "/logout" } satisfies NavLink] : []),
  ];

  return (
    <>
      <header
        id="site-header"
        className="fixed top-0 left-0 right-0 z-30 px-6 py-1 md:px-8 md:py-4 font-inconsolata"
      >
        <div className="flex items-center justify-between">
          <IntentLink
            href="/"
            className="header-glider text-black inline-flex items-center transition-opacity hover:opacity-70"
            aria-label="Home"
          >
            <Image
              src="/embassy-logo.png"
              unoptimized
              alt="Embassy"
              width={1510}
              height={590}
              priority
              className="h-[4.5rem] w-auto"
            />
          </IntentLink>

          <HeaderNav links={links} />
        </div>
      </header>
      <HeaderBehavior />
    </>
  );
}
