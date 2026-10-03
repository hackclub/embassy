import Image from "next/image";
import type { ReactNode } from "react";
import FaqList from "./landing/FaqList";
import FitText from "./landing/FitText";
import HoursBlocks from "./landing/HoursBlocks";
import Reveal from "./landing/Reveal";
import Section from "./landing/Section";
import ShopGrid from "./landing/ShopGrid";
import ShowcaseCarousel from "./landing/ShowcaseCarousel";

const MVP_GUIDE_URL = "https://en.wikipedia.org/wiki/Minimum_viable_product";
const HACKATIME_GUIDE_URL = "https://hackatime.hackclub.com/setup";
const SHIPPING_GUIDE_URL =
  "https://stardance.hackclub.com/resources/what_is_shipping";

const SLACK_CODE_URL = "https://app.slack.com/client/E09V59WQY1E/C0EA9S0A0";
const SLACK_EMBASSY_URL =
  "https://app.slack.com/client/E09V59WQY1E/C0BM1L56D19";

const SIGNIN = "/api/auth/signin?callbackUrl=/me";

function WhatIs({
  term,
  href,
  children,
}: {
  term: string;
  href: string;
  children: ReactNode;
}) {
  const id = `rw-whatis-${term.replace(/[^a-z]+/gi, "-").toLowerCase()}`;
  return (
    <span className="rw-whatis">
      <button
        type="button"
        className="rw-whatis__trigger"
        data-allow-small
        aria-describedby={id}
        aria-label={`What is ${term}?`}
      >
        ?
      </button>
      <span className="rw-whatis__popup" role="tooltip" id={id}>
        <span className="rw-whatis__text">{children}</span>{" "}
        <a href={href} target="_blank" rel="noopener noreferrer">
          What is {term}? Learn more →
        </a>
      </span>
    </span>
  );
}

const STEPS: { number: string; title: string; body: ReactNode }[] = [
  {
    number: "01",
    title: "Get an idea",
    body: "Anything relating to Identity. Be creative!",
  },
  {
    number: "02",
    title: "Start building",
    body: (
      <>
        Think out how to build your project or dive straight in and make an MVP{" "}
        <WhatIs term="an MVP" href={MVP_GUIDE_URL}>
          A Minimum Viable Product, it is the smallest version of your idea that
          actually works.
        </WhatIs>
        .
      </>
    ),
  },
  {
    number: "03",
    title: "Log your hours",
    body: (
      <>
        Spend <span className="rw-hl">7 hours</span> making your project. Hackatime{" "}
        <WhatIs term="Hackatime" href={HACKATIME_GUIDE_URL}>
          Hackatime tracks the time you spend coding so you can prove your 7
          hours.
        </WhatIs>{" "}
        keeps track of the time you spend making your project.
      </>
    ),
  },
  {
    number: "04",
    title: "Ship it",
    body: (
      <>
        Submit from your Embassy profile when your project is ready to ship{" "}
        <WhatIs term="shipping" href={SHIPPING_GUIDE_URL}>
          Shipping means publishing your finished project and submitting it for
          review.
        </WhatIs>
        .
      </>
    ),
  },
  {
    number: "05",
    title: "We review",
    body: "We look at your project and send you specialised feedback if it needs any changes, or we approve your project and you're good to go.",
  },
  {
    number: "06",
    title: "Get your Passport and ID",
    body: "Approved projects earn a Hack Club Passport and/or ID, mailed to you.",
  },
];

const MARQUEE_ITEMS = [
  "Log 7 hours",
  "Ship your project",
  "Get reviewed",
  "Earn a passport",
  "Get an ID",
  "Spend credits in the shop",
];

const faqs: { question: string; answer: ReactNode }[] = [
  {
    question: "What do I have to build?",
    answer: "Anything that's related to identity. Be creative with your ideas!",
  },
  {
    question: "How much time do I need?",
    answer: "You need to work on your project for at least 7 hours.",
  },
  {
    question: "Can beginners participate?",
    answer: (
      <>
        Absolutely! Beginners are always welcome, have any code related
        questions? Ask them in <a href={SLACK_CODE_URL}>#code</a>.
      </>
    ),
  },
  {
    question: "How do I submit?",
    answer: "Create a project in the Embassy platform and ship.",
  },
  {
    question: "What do I get?",
    answer:
      "Approved projects can earn a real Hack Club Passport and/or ID, mailed to you. It also works with Attend at Hack Club events.",
  },
  {
    question: "Is this free?",
    answer:
      "Yes. Embassy is a Hack Club program, and there is no cost to participate or receive an approved reward.",
  },
  {
    question: "When will my reward arrive?",
    answer:
      "After review, we prepare and mail your reward. It may take a little while, so be patient.",
  },
  {
    question: "I have another question…",
    answer: (
      <>
        Come say hi in <a href={SLACK_EMBASSY_URL}>#embassy</a> or email{" "}
        <a href="mailto:passports@hackclub.com">passports@hackclub.com</a>. We
        would love to hear from you.
      </>
    ),
  },
];

export default function Home() {
  return (
    <div className="rw-root">
      <nav className="rw-nav" aria-label="Embassy">
        <div className="rw-container">
          <a className="rw-nav__word" href="#top">
            Embassy
          </a>
          <a className="rw-nav__signin" href={SIGNIN}>
            Sign in
          </a>
        </div>
      </nav>

      <header className="rw-hero" id="top">
        <div className="rw-container">
          <span className="rw-hero__eyebrow">
            Build · Ship · Get a real passport
          </span>
          <h1 className="rw-hero__word" aria-label="Embassy">
            <FitText text="Embassy" className="rw-fit" staggerMs={50} />
          </h1>
          <div className="rw-hero__grid">
            <div>
              <p className="rw-hero__para">
                Build projects, and get a physical Hack Club Passport or ID. It
                works with Attend for checking in at Hack Club events, or you
                can keep it as a keepsake.
              </p>
              <div className="rw-hero__cta">
                <a className="rw-btn" href="/submit">
                  Start now
                </a>
                <a className="rw-link" href="#process">
                  How it works ↓
                </a>
              </div>
              <ul className="rw-hero__stats">
                <li>
                  <span className="rw-hero__stat-num">7</span>
                  <span className="rw-hero__stat-label">hours</span>
                </li>
                <li>
                  <span className="rw-hero__stat-num">1</span>
                  <span className="rw-hero__stat-label">project</span>
                </li>
                <li>
                  <span className="rw-hero__stat-num">1</span>
                  <span className="rw-hero__stat-label">real passport</span>
                </li>
              </ul>
            </div>
            <div className="rw-hero__art">
              <Image
                src="/embassy-passport.png"
                alt="A pixel-art Hack Club Passport"
                width={550}
                height={590}
                priority
              />
            </div>
          </div>
        </div>
      </header>

      <div className="rw-marquee" aria-label="How Embassy works, in short">
        {[0, 1].map((run) => (
          <div className="rw-marquee__run" aria-hidden={run === 1} key={run}>
            {MARQUEE_ITEMS.map((text) => (
              <span key={text}>
                {text}
                <i aria-hidden="true"> ✦ </i>
              </span>
            ))}
          </div>
        ))}
      </div>

      <main id="main-content">
        <section id="process" className="rw-section rw-section--paper" aria-labelledby="process-heading">
          <div className="rw-container rw-process__grid">
            <div className="rw-process__left">
              <Reveal>
                <span className="rw-eyebrow">01 / Process</span>
                <h2 id="process-heading" className="rw-h2">
                  How it <span className="rw-hl">works</span>
                </h2>
              </Reveal>
            </div>
            <ol className="rw-process__list">
              {STEPS.map((step, i) => (
                <Reveal as="li" key={step.number} index={Math.min(i, 5)}>
                  <div className="rw-process__row" data-check>
                    <span className="rw-process__num" aria-hidden="true">
                      {step.number}
                    </span>
                    <div>
                      <h3 className="rw-process__title">{step.title}</h3>
                      <p className="rw-process__desc">{step.body}</p>
                    </div>
                  </div>
                </Reveal>
              ))}
            </ol>
          </div>
        </section>

        <section className="rw-section rw-section--navy" aria-labelledby="hours-heading">
          <div className="rw-container">
            <span className="rw-eyebrow">02 / Hours</span>
            <div className="rw-hours__grid">
              <p className="rw-hours__num" aria-hidden="true">
                7
              </p>
              <div className="rw-hours__body">
                <h2 id="hours-heading" className="rw-h2">
                  <span className="rw-hl">hours</span>
                </h2>
                <p className="rw-hours__para">
                  Spend 7 hours making your project. Hackatime keeps track of
                  the time you spend making your project.
                </p>
                <div className="rw-hours__cta">
                  <a className="rw-btn" href="/submit">
                    Start now
                  </a>
                </div>
                <HoursBlocks />
              </div>
            </div>
          </div>
        </section>

        <Section
          id="shop"
          tone="paper"
          eyebrow="03 / Shop"
          titleId="shop-heading"
          h2ClassName="rw-shop__h2"
          title={
            <>
              Get your own{" "}
              <span className="rw-hl">
                passport, ID, stickers and so much other stuff
              </span>
            </>
          }
        >
          <ShopGrid />
          <p className="rw-shop__foot">More in the shop after you sign in.</p>
        </Section>

        <section className="rw-section rw-section--yellow" aria-labelledby="prizes-heading">
          <div className="rw-container">
            <ShowcaseCarousel
              eyebrow="04 / Past prizes"
              titleId="prizes-heading"
              title={
                <>
                  Check these <span className="rw-hl">out</span>
                </>
              }
            />
          </div>
        </section>

        <section className="rw-section rw-section--paper" aria-labelledby="faq-heading">
          <div className="rw-container">
            <div className="rw-faq__grid">
              <div className="rw-faq__left">
                <span className="rw-eyebrow">05 / FAQ</span>
                <h2 id="faq-heading" className="rw-h2">
                  questions?
                </h2>
                <p>Can&apos;t find it? Ask in the Hack Club Slack.</p>
              </div>
              <FaqList items={faqs} />
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
