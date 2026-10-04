"use client";

import { ReactNode } from "react";
import Link from "next/link";

interface RecipientLayoutProps {
  children: ReactNode;
  order: { ysws?: { name: string } | null; org: { name: string } };
  token: string;
}

export default function RecipientLayout({ children, order }: RecipientLayoutProps) {
  const yswsName = order.ysws?.name ?? order.org.name;

  return (
    <div className="min-h-screen bg-govuk-white">
      {/* This band was bg-hc-blue (#01bbff), which is not in the palette at all
          and put white on it at 2.20:1, so the org name sat at 1.80:1. Black is
          the token the design system already uses for a solid band (see
          .govuk-panel) and clears both easily. */}
      <header className="bg-govuk-black py-6 text-govuk-white">
        <div className="mx-auto max-w-2xl px-4">
          <h1 className="text-2xl font-bold">Hack Club Passport</h1>
          <p className="mt-1 text-sm text-govuk-grey-2">{yswsName}</p>
        </div>
      </header>

      {/* A div, not a <main>: the (site) layout's SiteMain already renders
          the page's single <main id="main-content"> landmark, so a <main>
          here would nest a second one inside it. */}
      <div className="mx-auto max-w-2xl px-4 py-8">
        <div className="bg-white border-2 border-govuk-black rounded-lg p-6 md:p-8">
          {children}
        </div>
      </div>

      <footer className="bg-govuk-grey-1 border-t-2 border-govuk-grey-2 py-6 mt-8">
        <div className="mx-auto max-w-2xl px-4 text-center text-sm text-govuk-grey-4">
          <p>Questions? Contact <a href="mailto:passports@hackclub.com" className="underline hover:text-hc-red">passports@hackclub.com</a></p>
          <p className="mt-1"><Link href="/" className="underline hover:text-hc-red">Back to Embassy</Link></p>
        </div>
      </footer>
    </div>
  );
}