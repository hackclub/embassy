import Image from "next/image";
import Link from "next/link";
import FadeIn from "../components/FadeIn";
import Feedback from "../components/Feedback";
import FloatingPassport from "./landing/FloatingPassport";
import StartNowButton from "./landing/StartNowButton";
import faqLinks from "../../content/faq-links.json";
import featuredItemsRaw from "../../content/featured.json";

type FeaturedLink = { label: string; href: string; external?: boolean };
type FeaturedDescPart = string | { text: string; href: string; title: string };
type FeaturedItem = {
  title: string;
  desc: string | FeaturedDescPart[];
  img: string;
  links?: FeaturedLink[];
};

const featuredItems = featuredItemsRaw as FeaturedItem[];
import page from "../../content/home.json";

export default function Home() {
  return (
    <div className="relative isolate pb-12">
      <div className="landing-grid" aria-hidden="true" />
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
        <section className="grid grid-cols-1 items-center gap-8 md:grid-cols-[1fr_auto] md:gap-12">
          <div>
            <h1 className="font-hc text-5xl leading-tight tracking-tight sm:text-6xl lg:text-7xl">
              Embassy
            </h1>

            <p className="mt-6 max-w-xl text-lg leading-relaxed text-govuk-grey-4">
              {page.heroIntro}
            </p>

            <div className="mt-8">
              <StartNowButton />
            </div>
          </div>

          <FloatingPassport />
        </section>

        <hr className="section-rule" />

        <section className="grid grid-cols-1 gap-10 md:grid-cols-3">
          <div className="md:col-span-2">
            <h2 className="text-xl font-bold">FAQs</h2>
            <p className="mt-1 text-sm text-govuk-text-muted">
              {page.faqSectionIntro}
            </p>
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
                    <p className="gem-c-image-card__description">
                      {typeof item.desc === "string" ? (
                        item.desc
                      ) : (
                        item.desc.map((part, i) =>
                          typeof part === "string" ? (
                            <span key={i}>{part}</span>
                          ) : (
                            <a
                              key={i}
                              href={part.href}
                              title={part.title}
                              className="underline underline-offset-4 hover:text-govuk-black"
                            >
                              {part.text}
                            </a>
                          ),
                        )
                      )}
                    </p>
                    {item.links?.length ? (
                      <ul className="mt-1 space-y-0.5">
                        {item.links.map((link) => (
                          <li key={link.href}>
                            <a
                              href={link.href}
                              {...(link.external
                                ? { target: "_blank", rel: "noopener noreferrer" }
                                : {})}
                              className="text-sm text-govuk-grey-4 underline underline-offset-4 hover:text-govuk-black"
                            >
                              {link.label}
                            </a>
                          </li>
                        ))}
                      </ul>
                    ) : null}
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
