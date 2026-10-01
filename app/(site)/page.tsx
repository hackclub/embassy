import Image from "next/image";
import type { ReactNode } from "react";
import LandingPixelBackground from "../components/LandingPixelBackground";

const MVP_GUIDE_URL = "https://en.wikipedia.org/wiki/Minimum_viable_product";
const HACKATIME_GUIDE_URL = "https://hackatime.hackclub.com/setup"
const SHIPPING_GUIDE_URL = "https://stardance.hackclub.com/resources/what_is_shipping";

const SLACK_CODE_URL = "https://app.slack.com/client/E09V59WQY1E/C0EA9S0A0";
const SLACK_EMBASSY_URL = "https://app.slack.com/client/E09V59WQY1E/C0BM1L56D19";

function WhatIs({
  term,
  href,
  children,
}: {
  term: string;
  href: string;
  children: ReactNode;
}) {
  return (
    <span className="embassy-whatis">
      <a
        className="embassy-whatis__trigger"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`What is ${term}? Learn more (opens in a new tab)`}
      >
        (?)
      </a>
      <span className="embassy-whatis__popup" role="tooltip">
        <span className="embassy-whatis__text">{children}</span>{" "}
        <a href={href} target="_blank" rel="noopener noreferrer">
          What is {term}? Learn more →
        </a>
      </span>
    </span>
  );
}

const steps: { number: string; title: string; body: ReactNode }[] = [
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
        Think out how to build your project or dive straight in and make an
        MVP{" "}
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
        Spend 7 hours making your project. Hackatime{" "}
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
    <div className="embassy-home embassy-home--shader">
      <LandingPixelBackground />
      {/* Legibility scrim so white text keeps contrast over bright dither blobs. */}
      <div
        aria-hidden="true"
        style={{ opacity: 0.25 }}
        className="landing-pixel-scrim pointer-events-none fixed inset-0 z-0 bg-gradient-to-b from-black/40 via-black/25 to-black/40"
      />
      <div className="embassy-grain" aria-hidden="true" />
      <header className="embassy-hero" id="top">
        <div className="embassy-hero__content">
          <div className="embassy-hero__copy">
            <h1>Embassy</h1>
            <p className="embassy-hero__intro">Build projects related to identity for 7 hours, and earn a physical Hack Club Passport or ID. It works with Attend for checking in at Hack Club events, or you can keep it as a keepsake.</p>
          </div>
          <div className="embassy-hero__art">
            <Image src="/embassy-passport.png" alt="A pixel-art Hack Club Passport" width={550} height={590} priority />
          </div>
        </div>
      </header>

      <section className="embassy-photos" aria-label="Photos from Hack Club events">
        <div className="embassy-photos__strip">
          {[1, 2, 3, 4, 5].map((n) => (
            <figure className="embassy-photo" key={n}>
              <div className="embassy-photo__frame">
                <span className="embassy-photo__label">Photo {n}</span>
                <span className="embassy-photo__hint">your image here</span>
              </div>
            </figure>
          ))}
        </div>
      </section>

      <main>
        <section className="embassy-section embassy-section--cream" id="about">
          <div className="embassy-section__body embassy-two-col">
            <h2>What is<br /><span>Embassy?</span></h2>
            <div><p className="embassy-lede">Embassy is a program by <a href="https://hackclub.com">Hack Club</a> where you build projects related to identity for 7 hours and earn your very own Hack Club ID or Passport :D</p></div>
          </div>
        </section>

        <section className="embassy-section embassy-section--ink" id="how">
          <div className="embassy-section__body"><h2>How it <span>works</span></h2><div className="embassy-steps">{steps.map((step) => <div className="embassy-step" key={step.number}><span className="embassy-step__number">{step.number}</span><div><h3>{step.title}</h3><p>{step.body}</p></div></div>)}</div></div>
        </section>

        <section className="embassy-section embassy-section--lavender" id="faq">
          <div className="embassy-section__body embassy-two-col"><h2>questions<span>?</span></h2><div className="embassy-faqs">{faqs.map((faq, index) => <details key={faq.question}><summary><span>{String(index + 1).padStart(2, "0")}</span>{faq.question}<b>+</b></summary><p>{faq.answer}</p></details>)}</div></div>
        </section>
      </main>
    </div>
  );
}
