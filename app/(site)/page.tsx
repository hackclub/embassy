import Image from "next/image";
import Link from "next/link";
import FadeIn from "../components/FadeIn";
import Feedback from "../components/Feedback";
import FloatingPassport from "./landing/FloatingPassport";
import faqLinks from "../../content/faq-links.json";
import featuredItems from "../../content/featured.json";
import page from "../../content/home.json";

export default function Home() {
  return (
    <div className="relative isolate pb-12">
      {/* The same 10px grid /me sits on (.hero-grid), recoloured for the cream
          landing ground: ink lines at 7% instead of black, laid under the
          content. Fixed rather than absolute so it covers the whole scrolled
          page, matching how /me's shell behaves. */}
      <div className="landing-grid" aria-hidden="true" />
      {/* Mobile-only page head. The fixed site header is hidden on `/`, so
          without this there is no logo at all below sm. Full-bleed band across
          the top of the page with the padding on the inside (rather than on the
          outer edge of a centred column), so it reads as a header rather than
          as a floating logo. In-flow, not fixed: it scrolls away and needs no
          layout offset to reserve space. */}
      <div className="relative z-10 border-b border-govuk-grey-2 bg-white/60 px-5 py-5 backdrop-blur-sm sm:hidden">
        <Link href="/" aria-label="Embassy home" className="inline-block">
          <Image
            src="/embassy-logo.png"
            alt="Embassy"
            width={1510}
            height={590}
            priority
            className="h-11 w-auto"
          />
        </Link>
      </div>
      <FadeIn className="relative z-10 mx-auto max-w-5xl px-5 pt-10 sm:pt-14">
        {/* Copy and art share the hero row from sm up. Below that the art is hidden
            and this collapses to a single column, so the copy keeps the full
            measure and starts at the top. */}
        <section className="grid grid-cols-1 items-center gap-8 md:grid-cols-[1fr_auto] md:gap-12">
          <div>
            {/* .font-hc is Zarathustra (app/globals.css), already loaded site-wide via
                the --font-zarathustra variable in app/layout.tsx. */}
            <h1 className="font-hc text-5xl leading-tight tracking-tight sm:text-6xl lg:text-7xl">
              Embassy
            </h1>

            <p className="mt-6 max-w-xl text-lg leading-relaxed text-govuk-grey-4">
              {page.heroIntro}
            </p>

            {/* Straight to the dashboard. Do NOT point this at /api/auth/signin: that
                endpoint always starts a fresh OAuth round-trip even with a
                valid session, so a signed-in maker got logged out and back in
                on every click. An unauthenticated hit on /me is bounced to
                sign-in with callbackUrl=/me by proxy.ts, which is the correct
                place for that decision. */}
            <div className="mt-8">
              <Link href="/me" className="govuk-button no-underline">
                Start now
              </Link>
            </div>
          </div>

          {/* Hidden on phones: the copy is the point at that width, and the art
              would push the headline below the fold. `hidden` also drops it from
              the preload queue, so phones skip the request entirely. */}
          <FloatingPassport />
        </section>

        <hr className="section-rule" />

        <section className="grid grid-cols-1 gap-10 md:grid-cols-3">
          <div className="md:col-span-2">
            <h2 className="text-xl font-bold">FAQs</h2>
            <p className="mt-1 text-sm text-govuk-text-muted">
              {page.faqSectionIntro}
            </p>
            {/* Questions render as plain headings, not links: the /faq page this used
                to point at no longer exists, so every one was a 404. The
                answer sits directly under its question on this page. */}
            <ul className="mt-4 space-y-5">
              {faqLinks.map((item) => (
                <li key={item.q}>
                  <h3 className="text-base font-bold">{item.q}</h3>
                  <p className="mt-1 text-sm text-govuk-text-muted">
                    {item.desc}
                  </p>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h2 className="text-xl font-bold">Featured</h2>
            <p className="mt-1 text-sm text-govuk-text-muted">
              {page.featuredSectionIntro}
            </p>
            {/* Same story as the FAQs: these hrefs point at /how-it-works and /faq,
                neither of which exists any more. Titles are plain headings
                until real destinations are decided. */}
            <div className="mt-4">
              {featuredItems.map((item) => (
                <div key={item.title} className="gem-c-image-card">
                  <div className="gem-c-image-card__image-wrapper">
                    <Image
                      src={item.img}
                      alt=""
                      width={90}
                      height={90}
                      className="gem-c-image-card__image"
                    />
                  </div>
                  <div className="gem-c-image-card__text-wrapper">
                    <h3 className="gem-c-image-card__title text-base font-bold">
                      {item.title}
                    </h3>
                    <p className="gem-c-image-card__description">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <Feedback />
      </FadeIn>
    </div>
  );
}
