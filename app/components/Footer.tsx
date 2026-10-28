"use client";

import { usePathname } from "next/navigation";
import ThemeToggle from "@/components/theme/ThemeToggle";
import MadeWith from "./MadeWith";

const HELP: { label: string; href: string; external?: boolean }[] = [
  { label: "Contact us", href: "mailto:passports@hackclub.com" },
  {
    label: "Fulfillment bounty",
    href: "https://forms.hackclub.com/bounty",
    external: true,
  },
];

const LEGAL: { label: string; href: string; external?: boolean }[] = [
  {
    label: "Terms",
    href: "https://hackclub.com/privacy-and-terms#hack-club-standard-terms-and-conditions",
    external: true,
  },
  {
    label: "Privacy",
    href: "https://hackclub.com/privacy-and-terms#hack-club-privacy-notice",
    external: true,
  },
];

function FooterLink({
  href,
  external,
  children,
}: {
  href: string;
  external?: boolean;
  children: React.ReactNode;
}) {
  const cls = "ft-link";
  if (external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
        {children}
      </a>
    );
  }
  return (
    <a href={href} className={cls}>
      {children}
    </a>
  );
}

export default function Footer() {
  const pathname = usePathname();
  const onMe = pathname === "/me" || pathname.startsWith("/me/");
  const onLanding = pathname === "/";
  const pocHandle = process.env.NEXT_PUBLIC_EMBASSY_POC_HANDLE?.trim() ?? "";
  const pocEmail = process.env.NEXT_PUBLIC_EMBASSY_POC_EMAIL?.trim() ?? "";
  return (
    <footer className={`ft${onMe ? " ft--grid" : ""}${onLanding ? " ft--landing" : ""}`}>
      <div className="ft-container">
        <div className="ft-links">
          <div>
            <p className="ft-madewith">
              <MadeWith />
            </p>
            <p className="ft-nonprofit">
              Hack Club is a 501(c)(3) nonprofit.{" "}
              <a className="ft-textlink" href="https://hackclub.com/donate" target="_blank" rel="noopener noreferrer">
                Donate
              </a>
            </p>
          </div>
          <nav aria-label="Help">
            <h2 className="ft-heading">Help</h2>
            <ul className="ft-list">
              {HELP.map((link) => (
                <li key={link.label}>
                  <FooterLink href={link.href} external={link.external}>
                    {link.label}
                  </FooterLink>
                </li>
              ))}
            </ul>
          </nav>
          <nav aria-label="Legal">
            <h2 className="ft-heading">Legal</h2>
            <ul className="ft-list">
              {LEGAL.map((link) => (
                <li key={link.label}>
                  <FooterLink href={link.href} external={link.external}>
                    {link.label}
                  </FooterLink>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="ft-bottom">
          {(pocHandle || pocEmail) && (
            <p className="ft-credit">
              * POC of Embassy is {pocHandle}
              {pocHandle && pocEmail ? ", " : ""}
              {pocEmail && <a href={`mailto:${pocEmail}`}>{pocEmail}</a>}
            </p>
          )}
          <div className="ft-bottom-theme">
            {!onLanding && <ThemeToggle />}
          </div>
        </div>
      </div>
    </footer>
  );
}
