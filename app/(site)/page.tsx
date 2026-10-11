import Image from "next/image";
import type { ReactNode } from "react";
import HeroBook from "./landing/HeroBook";
import StampButton from "./landing/StampButton";
import PhotoFan from "./landing/PhotoFan";
import LandingFaq from "./landing/LandingFaq";
import KonamiEgg from "./landing/KonamiEgg";
import ThemeToggle from "@/components/theme/ThemeToggle";

const MVP_GUIDE_URL = "https://en.wikipedia.org/wiki/Minimum_viable_product";
const HACKATIME_GUIDE_URL = "https://hackatime.hackclub.com/setup";
const SHIPPING_GUIDE_URL =
  "https://stardance.hackclub.com/resources/what_is_shipping";

const SLACK_CODE_URL = "https://app.slack.com/client/E09V59WQY1E/C0EA9S0A0";
const SLACK_EMBASSY_URL =
  "https://app.slack.com/client/E09V59WQY1E/C0BM1L56D19";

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

/**
 * The passport/ID spread under the section heading. Each entry is a real image
 * in `public/stuff`; `width`/`height` are the intrinsic pixel dimensions, which
 * Next needs to reserve the right aspect box before the file loads (otherwise
 * the row reflows as each image arrives).
 *
 * The scatter is data, not randomness, so server and client agree and the layout
 * is identical on every load:
 *   size  — rendered width, px. Deliberately uneven: a row of equal-width tiles
 *           reads as a grid no matter how it is rotated, so the sizes vary more
 *           than the eye expects.
 *   tilt  — resting rotation, degrees
 *   nudge — resting offset along each axis, px. This is what breaks the row:
 *           a flex row aligns items on one line by default, and the offsets are
 *           large enough to push tiles well off that shared baseline.
 *   drift — amplitude of the bump animation on each axis, px
 *   dur   — seconds for one full bump cycle. Differing these across tiles stops
 *           them moving in lockstep, which is what makes the drift read as
 *           floating rather than as a synchronised pulse.
 */
const items: {
  src: string;
  alt: string;
  tip: string;
  width: number;
  height: number;
  size: number;
  tilt: number;
  nudge: [number, number];
  drift: [number, number];
  dur: number;
}[] = [
  {
    src: "/stuff/passport.png",
    alt: "A Hack Club passport sticker",
    tip: "A Hack Club passport sticker",
    width: 550,
    height: 590,
    size: 150,
    tilt: -6,
    nudge: [-26, -52],
    drift: [9, 15],
    dur: 6.5,
  },
  {
    src: "/stuff/boarding_pass.png",
    alt: "A boarding pass sticker",
    tip: "Boarding pass stickers for every project",
    width: 610,
    height: 860,
    size: 128,
    tilt: 5,
    nudge: [18, 46],
    drift: [8, 17],
    dur: 7.8,
  },
  {
    src: "/stuff/yubikey.webp",
    alt: "A YubiKey",
    tip: "A YubiKey, for when you want to be extra secure",
    width: 600,
    height: 600,
    size: 196,
    tilt: -3,
    nudge: [4, -14],
    drift: [13, 11],
    dur: 7.1,
  },
  {
    src: "/stuff/neo.webp",
    alt: "A Neo thing",
    tip: "Neo — say hi to your maker",
    width: 600,
    height: 530,
    size: 162,
    tilt: 7,
    nudge: [-14, 62],
    drift: [10, 14],
    dur: 8.4,
  },
  {
    src: "/stuff/casio.webp",
    alt: "A Casio something",
    tip: "tells the time!",
    width: 500,
    height: 500,
    size: 138,
    tilt: -7,
    nudge: [24, 8],
    drift: [11, 16],
    dur: 6.9,
  },
  {
    src: "/stuff/HAJ.webp",
    alt: "A HAJ",
    tip: "it's a blahaj",
    width: 600,
    height: 419,
    size: 176,
    tilt: 4,
    nudge: [-20, 40],
    drift: [12, 10],
    dur: 7.5,
  },
  {
    src: "/stuff/Proton.jpg",
    alt: "A Proton",
    tip: "Proton, a privacy focused alternative to everything google",
    width: 800,
    height: 800,
    size: 122,
    tilt: -5,
    nudge: [16, -44],
    drift: [9, 14],
    dur: 8.8,
  },
  {
    src: "/stuff/barnav.png",
    alt: "Picture of barnav",
    tip: "Signed pciture of barnav",
    width: 192,
    height: 192,
    size: 108,
    tilt: 6,
    nudge: [-8, 58],
    drift: [8, 12],
    dur: 6.2,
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
    <div className="embassy-home">
      <ThemeToggle />
      <div className="embassy-grain" aria-hidden="true" />
      <header className="embassy-hero" id="top">
        <div className="embassy-hero__content">
          <div className="embassy-hero__copy">
            <h1>Embassy</h1>
            <p className="embassy-hero__intro">
              Build projects, and get a physical Hack Club Passport or ID. It
              works with Attend for checking in at Hack Club events, or you can
              keep it as a keepsake.
            </p>
            <p className="embassy-hero__byline">
              by{" "}
              <a
                href="https://hackclub.enterprise.slack.com/team/U08RVF1BAN4"
                target="_blank"
                rel="noopener noreferrer"
                className="ft-textlink"
                style={{ padding: "0 2px", minHeight: 0 }}
              >
                barnav
              </a>
              {", "}
              <a
                href="https://hackclub.enterprise.slack.com/team/U09H4M0523Z"
                target="_blank"
                rel="noopener noreferrer"
                className="ft-textlink"
                style={{ padding: "0 2px", minHeight: 0 }}
              >
                dsg
              </a>
              {", "}
              <a
                href="https://hackclub.enterprise.slack.com/team/U0A2EKA9FAL"
                target="_blank"
                rel="noopener noreferrer"
                className="ft-textlink"
                style={{ padding: "0 2px", minHeight: 0 }}
              >
                cloud
              </a>{" "}
              and{" "}
              <a
                href="https://hackclub.enterprise.slack.com/team/U0A9DV4BPPH"
                target="_blank"
                rel="noopener noreferrer"
                className="ft-textlink"
                style={{ padding: "0 2px", minHeight: 0 }}
              >
                riitam
              </a>
            </p>
            <div className="embassy-hero__cta">
              <StampButton href="/submit">Start now</StampButton>
            </div>
          </div>
          <div className="embassy-hero__art">
            <HeroBook />
          </div>
        </div>
      </header>

      <main>
        {/* Social proof sits directly under the hero, before the explainer:
            someone who has only read the h1 and the intro already sees other
            people's work, and the "how it works" grid then reads as the detail
            for someone who is now interested. */}
        <section className="embassy-photos" aria-label="Photos from Hack Club events">
          <PhotoFan />
        </section>

        <section className="embassy-section embassy-section--cream" id="how">
          <div className="embassy-section__body">
            <h2>
              How it <span>works</span>
            </h2>
            <div className="embassy-steps">
              {steps.map((step) => (
                <div className="embassy-step" key={step.number}>
                  <span className="embassy-step__number">{step.number}</span>
                  <div>
                    <h3>{step.title}</h3>
                    <p>{step.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section
          className="embassy-section embassy-section--cream embassy-section--passport"
          id="passport"
        >
          <div className="embassy-section__body">
            <h2>
              Get your own
              <br />
              <span>passport, ID, stickers and cool hack club swag</span>
            </h2>
            <div className="embassy-items">
              {items.map((item, index) => (
                <span
                  className="embassy-item"
                  key={item.src}
                  // Everything the CSS animates is handed over as a custom
                  // property, so the keyframe can compose them without the
                  // component owning any animation state.
                  // The delay is negative and derived from the index so the tiles
                  // start already out of phase — see .embassy-item in globals.css.
                  style={
                    {
                      "--size": `${item.size}px`,
                      "--tilt": `${item.tilt}deg`,
                      "--nudge-x": `${item.nudge[0]}px`,
                      "--nudge-y": `${item.nudge[1]}px`,
                      "--drift-x": `${item.drift[0]}px`,
                      "--drift-y": `${item.drift[1]}px`,
                      "--dur": `${item.dur}s`,
                      "--delay": `${-(index * 1.7).toFixed(2)}s`,
                    } as React.CSSProperties
                  }
                  // tabIndex makes the tile focusable so the tooltip is reachable
                  // by keyboard, not just by pointer.
                  tabIndex={0}
                >
                  <Image
                    src={item.src}
                    alt={item.alt}
                    width={item.width}
                    height={item.height}
                    loading="lazy"
                    decoding="async"
                    sizes="(max-width: 768px) 40vw, 200px"
                  />
                  <span className="embassy-item__tip" role="tooltip">
                    {item.tip}
                  </span>
                </span>
              ))}
            </div>
          </div>
        </section>

        <section className="embassy-section embassy-section--lavender" id="faq">
          <div className="embassy-section__body embassy-two-col">
            <h2>
              questions<span>?</span>
            </h2>
            <LandingFaq items={faqs} />
          </div>
        </section>
      </main>
      <KonamiEgg />
    </div>
  );
}
