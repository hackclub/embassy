"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import FooterDither from "./FooterDither";
import MadeWith from "./MadeWith";

const MORE_FROM_US: { label: string; href: string; external?: boolean }[] = [
  { label: "Your dashboard", href: "/me" },
  {
    label: "Hackatime",
    href: "https://hackatime.hackclub.com",
    external: true,
  },
  { label: "For organizers", href: "mailto:passports@hackclub.com" },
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
  // stays pure white; yellow is hover-only.
  const cls =
    "pointer-events-auto font-semibold text-white underline decoration-2 underline-offset-4 [text-shadow:0_1px_8px_rgba(0,0,0,0.55)] transition-colors hover:text-pix-yellow hover:decoration-pix-yellow focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-pix-yellow";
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
  const pathname = usePathname() ?? "";
  // Landing rework: `/` has its own full-page shader (fixed layer behind
  // everything). The footer goes transparent and skips its own canvas there
  // so the two shaders don't stack and seam — the page shader shows straight
  // through, including its old cream top-fade which would otherwise band.
  const isLanding = pathname === "/";
  return (
    <footer
      data-header-dark
      className={
        isLanding
          ? "relative isolate flex min-h-[55vh] flex-col overflow-hidden bg-transparent text-white"
          : "relative isolate flex min-h-[55vh] flex-col overflow-hidden bg-[#006B3F] text-white"
      }
    >
      {!isLanding && <FooterDither />}
      {/* Legibility scrim so white text keeps its 6.61:1 contrast over the
          animated dither. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-[60%] bg-gradient-to-t from-black/40 via-black/15 to-transparent"
      />
      <div className="pointer-events-none relative z-10 mt-auto flex flex-col-reverse flex-wrap items-start justify-between gap-8 px-6 pb-8 pt-20 [text-shadow:0_1px_8px_rgba(0,0,0,0.55)] md:flex-row md:items-end md:px-12">
        <div className="font-inconsolata text-white">
          <p className="text-sm font-semibold uppercase leading-[2] tracking-wide">
            <MadeWith />
            <br />
            <FooterLink href="https://hackclub.com/donate" external>
              Donate [501(c)(3) nonprofit]
            </FooterLink>
            <br />
            <FooterLink href="mailto:passports@hackclub.com">
              Contact us
            </FooterLink>
            <br />
            <span>* POC of Embassy is @barnav — </span>
            <FooterLink href="mailto:barnav@hackclub.com">
              barnav@hackclub.com
            </FooterLink>
          </p>
        </div>
        <div className="text-right font-inconsolata">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-white">
            more from us
          </p>
          <p className="mt-4 text-base font-semibold uppercase leading-[2.2]">
            {MORE_FROM_US.map((link, i) => (
              <span key={link.label}>
                {i > 0 && <br />}
                <FooterLink href={link.href} external={link.external}>
                  {link.label}
                </FooterLink>
              </span>
            ))}
          </p>
        </div>
      </div>
    </footer>
  );
}
