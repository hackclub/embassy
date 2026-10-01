"use client";

import Link from "next/link";
import FooterDither from "./FooterDither";
import MadeWith from "./MadeWith";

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
  {
    label: "Fulfillment bounty",
    href: "https://forms.hackclub.com/bounty",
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
  // Contrast-checked on #006B3F: white 6.61:1 (best, AA pass), cream
  // #FFFBF1 6.40:1, yellow #FFEE00 5.51:1, black 3.17:1 (fail). So body
  // stays pure white; yellow is hover-only. (The dither speckle is white too,
  // so the copy-clearance mask in FooterDither still applies.)
  const cls =
    // No font-weight and no text-color utility: the footer sets weight 400 and
    // opacity 80%, and both must be inherited. A `text-white` here would
    // override the wrapper's opacity and render this link at full strength.
    "pointer-events-auto underline decoration-2 underline-offset-4 [text-shadow:0_1px_8px_rgba(0,0,0,0.55)] transition-colors hover:text-pix-yellow hover:decoration-pix-yellow focus-visible:outline-2 focus-visible:underline-offset-4 focus-visible:outline-pix-yellow";
  if (external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
        {children}
      </a>
    );
  }
  if (href.startsWith("mailto:")) {
    return (
      <a href={href} className={cls}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={cls}>
      {children}
    </Link>
  );
}

export default function Footer() {
  return (
    <footer
      data-header-dark
      // Inter rather than the previous Inconsolata. Inter is registered as
      // --font-gds (app/layout.tsx); note `font-sans` would NOT give Inter here
      // — that variable resolves to Geist — so the family is applied directly.
      className="relative isolate flex min-h-[55vh] flex-col overflow-hidden bg-[#006B3F] text-white [font-family:var(--font-gds)] [font-weight:400]"
    >
      <FooterDither />
      {/* Legibility scrim so white text keeps its 6.61:1 contrast over the
          animated dither. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-[60%] bg-gradient-to-t from-black/40 via-black/15 to-transparent"
      />
      <div className="relative z-10 mt-auto flex flex-col-reverse flex-wrap items-start justify-between gap-8 px-6 pb-8 pt-20 text-white/80 [text-shadow:0_1px_8px_rgba(0,0,0,0.55)] md:flex-row md:items-end md:px-12">
        <div>
          {/* A list rather than <br />-separated text: `space-y` gives real
              vertical rhythm between the stacked links, which line breaks
              cannot. Opacity is inherited from the wrapper above so the links
              and the surrounding text dim together. */}
          <ul className="space-y-4 text-sm">
            <li>
              <MadeWith />
            </li>
            <li>
              <FooterLink href="https://hackclub.com/donate" external>
                Donate [501(c)(3) nonprofit]
              </FooterLink>
            </li>
            <li>
              <FooterLink href="mailto:passports@hackclub.com">
                Contact us
              </FooterLink>
            </li>
            <li>
              * POC of Embassy is @barnav —{" "}
              <FooterLink href="mailto:barnav@hackclub.com">
                barnav@hackclub.com
              </FooterLink>
            </li>
          </ul>
        </div>
        {/* Legal replaces the old "more from us" column. */}
        <nav aria-label="Legal">
          <ul className="flex flex-wrap gap-x-6 gap-y-4 text-sm">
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
    </footer>
  );
}
