import Image from "next/image";
import type { ReactNode } from "react";
import HeroBook from "./landing/HeroBook";
import StampButton from "./landing/StampButton";
import LandingFaq from "./landing/LandingFaq";
import KonamiEgg from "./landing/KonamiEgg";
import DraggableSwag from "./landing/DraggableSwag";
import HeroEmailForm from "./landing/HeroEmailForm";

const SLACK_CODE_URL = "https://app.slack.com/client/E09V59WQY1E/C0EA9S0A0";
const SLACK_EMBASSY_URL =
  "https://app.slack.com/client/E09V59WQY1E/C0BM1L56D19";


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
    width: 600,
    height: 600,
    size: 196,
    tilt: -3,
    nudge: [4, -14],
    drift: [13, 11],
    dur: 7.1,
  },
  {
    src: "/java-card.avif",
    width: 1018,
    height: 1024,
    size: 162,
    tilt: 7,
    nudge: [-14, 62],
    drift: [10, 14],
    dur: 8.4,
  },
  {
    src: "/stuff/casio.webp",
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

import LandingLightTheme from "./landing/LandingLightTheme";

export default function Home() {
  return (
    <div className="embassy-home">
      <LandingLightTheme />
      <div className="embassy-grain" aria-hidden="true" />
      <div className="embassy-grid" aria-hidden="true" />
      <header className="embassy-hero" id="top">
        <div className="embassy-hero__badge" aria-hidden="true">
          {/* Plain img: decorative badge, keeps its native aspect. */}
          <img src="/hackclub.webp" alt="" />
        </div>
        <div className="embassy-hero__cta">
          <StampButton href="/auth/signin?callbackUrl=/me">Login</StampButton>
        </div>
        <div className="embassy-hero__logo">
          <Image
            src="/embassy-logo.png"
            alt="Hack Club Embassy logo"
            width={220}
            height={86}
            priority
          />
        </div>
        <div className="embassy-hero__content embassy-hero__content--solo">
          <div className="embassy-hero__copy">
            <h1>
              Get your own
              <br />
              hack club id
            </h1>
            <HeroEmailForm />
            {/* Desc parked for now. */}
            {false && (
              <p className="embassy-hero__intro">
                little memory of your journey through Hack Club every workshop
                you&apos;ve been to, every IRL event you&apos;ve attended, and
                all the little moments and experiences that make your journey
                special also works with attend
              </p>
            )}
          </div>
        </div>
        {/* Passport-page furniture over the bg image (image itself untouched):
            a sewn thread frame plus the perforated folio down the right edge. */}
        <div className="embassy-hero__frame" aria-hidden="true" />
        <div className="embassy-hero__folio" aria-hidden="true">
          HC260117
        </div>
        {/* Rubber entry stamps on the bg, same ink treatment as the book. */}
        <div
          className="embassy-hero__stamp embassy-hero__stamp--coral"
          aria-hidden="true"
        >
          <Image
            src="/coral.png"
            alt=""
            width={512}
            height={512}
            loading="lazy"
            decoding="async"
            draggable={false}
          />
        </div>
        <div
          className="embassy-hero__stamp embassy-hero__stamp--fallout"
          aria-hidden="true"
        >
          <Image
            src="/fallout_stamp.png"
            alt=""
            width={512}
            height={512}
            loading="lazy"
            decoding="async"
            draggable={false}
          />
        </div>
        <p className="embassy-hero__credit">
          built with{" "}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/heidi-love.png" alt="" loading="lazy" />
          by barnav, cloud, dsg and riitam!
        </p>
      </header>

      <main>
        <section className="embassy-section embassy-section--whatis">
          <div className="embassy-section__body">
            <div className="embassy-whatisbox">
              <div>
                <p className="embassy-whatisbox-kicker">What is</p>
                <p className="embassy-whatisbox-name">
                  embassy<span>?</span>
                </p>
                <p className="embassy-whatisbox-desc">
                  Build projects, and get a physical Hack Club Passport or ID.
                  It works with Attend for checking in at Hack Club events, or
                  you can keep it as a keepsake.
                </p>
              </div>
              <div className="embassy-whatisbox-art" aria-hidden="true">
                <Image
                  src="/embassy-passport.png"
                  alt=""
                  width={550}
                  height={590}
                  loading="lazy"
                  decoding="async"
                  draggable={false}
                />
              </div>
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
                <DraggableSwag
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
                >
                  <Image
                    src={item.src}
                    alt=""
                    width={item.width}
                    height={item.height}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    sizes="(max-width: 768px) 40vw, 200px"
                  />
                </DraggableSwag>
              ))}
            </div>
          </div>
        </section>

        <section className="embassy-section embassy-section--lavender" id="faq">
          <div className="embassy-section__body embassy-two-col">
            <div>
              <h2>
                questions<span>?</span>
              </h2>
              <div className="embassy-faqbook">
                <HeroBook />
              </div>
            </div>
            <LandingFaq items={faqs} />
          </div>
        </section>
      </main>
      <KonamiEgg />
    </div>
  );
}
