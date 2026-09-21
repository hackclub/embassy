import Image from "next/image";
import Link from "next/link";
import FadeIn from "../components/FadeIn";
import Feedback from "../components/Feedback";
import PassportIntro from "./landing/PassportIntro";
import home from "../../content/home.json";

const SLACK_URL = "https://app.slack.com/client/E09V59WQY1E/C0BM1L56D19";

type FaqItem = { q: string; desc: string };
type FeaturedItem = { title: string; desc: string; href: string; img: string };

const faqLinks: FaqItem[] = [
  {
    q: "What do I have to build?",
    desc: "Spend 7 hours building something around identity — an ID, a login, an NFC badge, whatever excites you.",
  },
  {
    q: "How do I submit?",
    desc: "Submit from your Embassy profile (/me). Real humans read every project, so please be patient.",
  },
  {
    q: "What do I get?",
    desc: "Approved projects earn a real Hack Club Passport and/or ID, mailed to your door. It works with Attend at events.",
  },
];

const featuredItems: FeaturedItem[] = [
  {
    title: "Your Embassy profile",
    desc: "Track projects, hours, and submissions from /me.",
    href: "/me",
    img: "/passport.png",
  },
  {
    title: "Meet Heidi",
    desc: "The Embassy mascot — she stamps passports.",
    href: SLACK_URL,
    img: "/heidi.png",
  },
  {
    title: "The Passport",
    desc: "A real Hack Club Passport, mailed to your door.",
    href: SLACK_URL,
    img: "/embassy-passport.png",
  },
];

export default function Home() {
  return (
    <div className="pb-12">
      <PassportIntro />
      <FadeIn className="mx-auto max-w-5xl px-5 pt-24 md:pt-28">
        <section>
          <h1 className="text-3xl font-bold leading-tight tracking-tight sm:text-4xl lg:text-5xl">
            Apply for your <span className="font-hc text-hc">hackclub</span> ID
          </h1>

          <p className="mt-6 max-w-xl text-lg leading-relaxed text-govuk-grey-4">
            {home.heroIntro}
          </p>

          <div className="mt-8">
            <Link
              href={SLACK_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="govuk-button govuk-button--start no-underline"
            >
              Start now
            </Link>
          </div>
        </section>

        <hr className="section-rule" />

        <section className="grid grid-cols-1 gap-10 md:grid-cols-3">
          <div className="md:col-span-2">
            <h2 className="text-xl font-bold">FAQs</h2>
            <p className="mt-1 text-sm text-govuk-text-muted">
              {home.faqSectionIntro}
            </p>
            <ul className="mt-4 space-y-5">
              {faqLinks.map((item) => (
                <li key={item.q}>
                  <p className="text-base font-bold text-govuk-blue">
                    {item.q}
                  </p>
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
              {home.featuredSectionIntro}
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
                    <h3 className="gem-c-image-card__title">
                      <Link
                        href={item.href}
                        className="text-base font-bold text-govuk-blue underline underline-offset-4 hover:text-govuk-blue-hover"
                      >
                        {item.title}
                      </Link>
                    </h3>
                    <p className="gem-c-image-card__description">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <hr className="section-rule" />

        <Feedback />
      </FadeIn>
    </div>
  );
}

