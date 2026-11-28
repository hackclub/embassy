import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { isMaintenanceOn } from "@/lib/maintenance";
import { slickPanelClass, slickPillClass } from "../(site)/me/cardFinish";

export const metadata: Metadata = {
  title: "Moving house",
  robots: { index: false },
};

export const dynamic = "force-dynamic";

const steps = ["packing up your projects", "moving the shop", "unpacking stamps"];

export default function MigratingPage() {
  if (!isMaintenanceOn()) redirect("/");

  return (
    <main
      id="main-content"
      className="flex flex-1 items-center justify-center bg-[radial-gradient(ellipse_at_top,rgba(0,0,0,0.04),transparent_60%)] px-4 py-16 dark:bg-[radial-gradient(ellipse_at_top,rgba(255,255,255,0.05),transparent_60%)]"
    >
      <section className={`${slickPanelClass} w-full max-w-md p-6 sm:p-8`}>
        <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.12em] text-govuk-text-muted">
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-govuk-green opacity-60 motion-reduce:animate-none" />
            <span className="relative inline-flex size-2 rounded-full bg-govuk-green" />
          </span>
          migration in progress
        </p>
        <h1 className="mt-4 font-pixel-hackers text-4xl leading-none sm:text-5xl">
          we&apos;re moving house
        </h1>
        <p className="mt-4 text-[0.9375rem] leading-6 text-govuk-text-muted">
          Embassy is moving to its new home. Nothing you made is lost: your projects, hours and
          stamps are coming along. Check back in a little while.
        </p>
        <ul className="mt-6 grid gap-2">
          {steps.map((step, stepIndex) => (
            <li
              key={step}
              className="flex items-center gap-3 rounded-xl bg-black/[0.035] px-3.5 py-2.5 text-sm dark:bg-white/[0.05]"
            >
              <span
                aria-hidden
                style={{ animationDelay: `${stepIndex * 300}ms` }}
                className="size-1.5 animate-pulse rounded-full bg-current motion-reduce:animate-none"
              />
              {step}
            </li>
          ))}
        </ul>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <Link href="/" className={slickPillClass}>
            try again
          </Link>
          <Link
            href="/auth/signin?callbackUrl=/me"
            className="text-xs text-govuk-text-muted underline-offset-4 hover:underline"
          >
            staff sign in
          </Link>
        </div>
      </section>
    </main>
  );
}
