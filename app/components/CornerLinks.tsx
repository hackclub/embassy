"use client";

import { usePathname } from "next/navigation";
import { isGuidesPath } from "./chromelessPaths";
import { fulfillmentBountyHref, privacyHref, termsHref } from "./legalLinks";

const cornerLinks = [
  { label: "Terms", href: termsHref },
  { label: "Privacy", href: privacyHref },
  { label: "Fulfillment bounty", href: fulfillmentBountyHref },
];

export default function CornerLinks() {
  const pathname = usePathname();
  const inDocs = pathname === "/docs" || pathname.startsWith("/docs/");
  const footerHidden =
    pathname === "/me" || pathname.startsWith("/me/") || isGuidesPath(pathname);
  if (!footerHidden) return null;
  return (
    <nav
      aria-label="Legal"
      // the docs have text at their foot that floating links would cover
      className={
        inDocs
          ? "flex h-8 items-center justify-center gap-x-2 text-[11px] leading-4"
          : "pointer-events-none fixed bottom-1 right-1 z-10 flex max-w-[calc(100vw-0.5rem)] flex-wrap justify-end gap-x-2 text-[11px] leading-4 sm:bottom-2 sm:right-2"
      }
    >
      {cornerLinks.map((link) => (
        <a
          key={link.label}
          href={link.href}
          target="_blank"
          rel="noopener noreferrer"
          className="pointer-events-auto rounded bg-govuk-white/80 px-1 text-govuk-grey-4 underline opacity-70 hover:opacity-100 focus:opacity-100 dark:text-white"
        >
          {link.label}
        </a>
      ))}
    </nav>
  );
}
