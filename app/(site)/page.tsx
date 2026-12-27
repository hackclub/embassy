import Image from "next/image";
import type { ReactNode } from "react";
import { preload } from "react-dom";
import { embassyEndText } from "@/lib/embassyEnd";
import StampButton from "./landing/StampButton";
import LandingFaq from "./landing/LandingFaq";
import KonamiEgg from "./landing/KonamiEgg";
import DraggableSwag from "./landing/DraggableSwag";
import HeroEmailForm from "./landing/HeroEmailForm";

const slackEmbassyUrl = process.env.NEXT_PUBLIC_SLACK_EMBASSY_URL?.trim() ?? "";

const items: {
  src: string;
  width: number;
  height: number;
  size: number;
  tilt: number;
  nudge: [number, number];
  drift: [number, number];
  dur: number;
  // the file is no bigger than what the optimizer would send
  asIs?: boolean;
}[] = [
  {
    src: "/stuff/passport.png",
    asIs: true,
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
    asIs: true,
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
    asIs: true,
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
    asIs: true,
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
    asIs: true,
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
    asIs: true,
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
    question: "How many stamps do I get per hour?",
    answer: "10 stamps per hour, or 11 if your reviewer accepts your zine.",
  },
  {
    question: "How much work does each reward take?",
    answer:
      "The Passport costs 80 stamps, about 8 hours of work. The ID costs 70 stamps, about 7 hours.",
  },
  {
    question: "How are hours counted?",
    answer:
      'Decimal hours are converted to minutes, so 4.4h = 4h 24m. Reviewers may round tracked time, e.g. "4h counted (4.3h tracked)".',
  },
  {
    question: "What kind of project can I ship?",
    answer:
      "Software or hardware, any theme. It should be more than a basic project: add unique features and show effort, and include a proper README and schema. Special events can have a required theme, like the Halloween challenge.",
  },
  {
    question: "When does Embassy end?",
    answer: `Embassy ends on ${embassyEndText()}`,
  },
  {
    question: "Can I move my project over from other ysws?",
    answer:
      "Yes. Make a new project in Embassy and don't submit it in that ysws. If you already submitted, ask that ysws team and get it rejected, unless it's already approved.",
  },
  {
    question: "How long do reviews take?",
    answer:
      "Fast enough. T1 reviews are done within hours, and fraud reviews are done once 10 projects are in the queue.",
  },
  {
    question: "Why was my project rejected by the Fraud Squad with no reason?",
    answer:
      "Reasons aren't shared. If you think it was a mistake, follow the appeal instructions in your feedback.",
  },
  {
    question: "Do I need an HCB account to receive grants?",
    answer:
      "Yes. Create one with the same email as your Hack Club account. You'll get a virtual Visa card with the funds loaded.",
  },
  {
    question: "When does fulfillment happen?",
    answer:
      "Fulfillment starts once HCB receives funds. After that, grants take about a week or so.",
  },
  {
    question: "Where can I see the HCB org?",
    answer: (
      <>
        It&apos;s public:{" "}
        <a href="https://hcb.hackclub.com/ysws-embassy">
          hcb.hackclub.com/ysws-embassy
        </a>
      </>
    ),
  },
  {
    question: "Where can I see my orders?",
    answer: 'There\'s now a "My orders" dashboard. It lists your orders.',
  },
  {
    question: "What's the difference between the Passport and the ID?",
    answer:
      "Both have NFC. The Passport can be stamped at in-person events. The ID is made of PETG, so it lasts much longer.",
  },
  {
    question: "What's printed on them?",
    answer:
      "Your name, date of birth, and possibly something fun. Details aren't finalized.",
  },
  {
    question: "How long does shipping take?",
    answer:
      "About 2-3 weeks from HQ, shipped in bulk after prototyping and quality tests. This includes the EU.",
  },
  {
    question: "Is there a bundle discount?",
    answer: "No, pricing is too tight right now.",
  },
  {
    question: "Still stuck?",
    answer: (
      <>
        Ask in the channel{" "}
        {slackEmbassyUrl ? <a href={slackEmbassyUrl}>#embassy</a> : "#embassy"}{" "}
        or email{" "}
        <a href="mailto:passports@hackclub.com">passports@hackclub.com</a>.
      </>
    ),
  },
];

export default function Home() {
  preload("/assemble.avif", {
    as: "image",
    type: "image/avif",
    fetchPriority: "high",
  });

  return (
    <div className="embassy-home">
      <div className="embassy-grain" aria-hidden="true" />
      <div className="embassy-grid" aria-hidden="true" />
      <header className="embassy-hero" id="top">
        <div className="embassy-hero__badge" aria-hidden="true">
          <img src="/hackclub.webp" alt="" />
        </div>
        <div className="embassy-hero__cta">
          <StampButton href="/auth/signin?callbackUrl=/me">Login</StampButton>
        </div>
        <div className="embassy-hero__logo">
          <Image
            src="/embassy-logo.png"
            unoptimized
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
        <div className="embassy-hero__frame" aria-hidden="true" />
        <div className="embassy-hero__folio" aria-hidden="true">
          HC260117
        </div>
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
          built with {/* eslint-disable-next-line @next/next/no-img-element */}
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
                  unoptimized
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
                    unoptimized={item.asIs}
                  />
                </DraggableSwag>
              ))}
            </div>
          </div>
        </section>

        <section className="embassy-section embassy-section--lavender" id="faq">
          <div className="embassy-section__body">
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
