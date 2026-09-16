import Link from "next/link";
import GliderHero from "./me/skin/GliderHero";
import PixelButton from "./me/skin/PixelButton";
import DitherFilters from "./landing/DitherFilters";
import PhotoCollageItems from "./landing/PhotoCollageItems";
import ShipCard from "./landing/ShipCard";
import EmailCapture from "./landing/EmailCapture";
import PixelTrail from "@/app/components/PixelTrail";

const SLACK_URL = "https://app.slack.com/client/E09V59WQY1E/C0BM1L56D19";
const LANDING_CTA_MODE = process.env.LANDING_CTA_MODE ?? "login";

export default function Home() {
  return (
    <main className="landing -mt-[72px] md:-mt-[80px]">
      <DitherFilters />
      <PixelTrail />
      <GliderHero className="flex items-start gap-16 px-4 pt-64 sm:px-10 md:px-40 md:pt-32">
        <div className="relative z-10 flex flex-col gap-6">
          <h1 className="font-pixel-hackers noselect shrink-0 pb-2 leading-[0.85] text-black">
            <span className="block text-3xl text-black/45 sm:text-4xl md:text-5xl">
              Hack Club
            </span>
            <span className="-mt-1 block text-7xl sm:text-8xl md:text-[8.5rem]">
              Embassy
            </span>
          </h1>
          <p className="mb-6 max-w-[36rem] font-inconsolata font-semibold uppercase leading-relaxed text-black sm:text-base md:text-lg">
            I wanted something that felt a little more Hack Club than
            scanning a QR code and walking in. So I started building a{" "}
            <span className="text-pix-purple">real ID and passport</span>{" "}
            for Hack Clubbers, something you can carry to events, collect{" "}
            <span className="text-pix-magenta">stamps</span> in, and slowly
            turn into a <span className="text-pix-blue">record</span> of
            everywhere you&apos;ve been.
          </p>
          {LANDING_CTA_MODE === "email" ? (
            <EmailCapture />
          ) : (
            <PixelButton
              href="/api/auth/signin?callbackUrl=/me"
              cols={10}
              count={50}
              pixelColor="var(--color-pix-purple)"
            >
              start now
            </PixelButton>
          )}
          <p className="font-inconsolata text-sm font-bold uppercase tracking-[0.12em] text-black/50">
            * POC of Embassy is @barnav —{" "}
            <a
              href="mailto:barnav@hackclub.com"
              className="underline underline-offset-4 hover:text-pix-purple"
            >
              barnav@hackclub.com
            </a>
          </p>
        </div>
      </GliderHero>

      <div
        data-header-dark
        className="photo-collage photo-collage--desktop relative z-[3] hidden overflow-visible bg-black md:block"
      >
        <PhotoCollageItems />
      </div>

      <section className="photo-collage-after relative z-[2] flex min-h-screen flex-col items-center overflow-hidden bg-black px-8 pb-16 text-center text-[var(--color-pix-ink)]">
        <div id="how-it-works" className="relative mb-72">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            className="mx-auto h-8 w-8 text-[var(--color-pix-yellow)]"
            fill="currentColor"
          >
            <polygon points="22 17 22 19 21 19 21 20 20 20 20 21 18 21 18 22 16 22 16 23 10 23 10 22 8 22 8 21 6 21 6 20 5 20 5 19 4 19 4 17 3 17 3 15 2 15 2 9 3 9 3 7 4 7 4 5 5 5 5 4 6 4 6 3 8 3 8 2 10 2 10 1 15 1 15 2 13 2 13 3 11 3 11 4 10 4 10 6 9 6 9 8 8 8 8 12 9 12 9 14 10 14 10 16 11 16 11 17 13 17 13 18 15 18 15 19 19 19 19 18 21 18 21 17 22 17" />
          </svg>
          <p className="max-w-[32rem] pb-6 pt-6 font-pixel-hackers text-4xl leading-relaxed md:text-6xl">
            Why?
          </p>
          <p className="max-w-[32rem] font-polysans text-l leading-relaxed">
            <a
              href="https://fallout.hackclub.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="highlight underline transition-colors duration-300 hover:text-[var(--color-pix-yellow)] motion-reduce:transition-none"
            >
              Fallout
            </a>{" "}
            was my first Hack Club event. I still remember checking in and
            thinking that there had to be a more fun way to do this. Instead of just scanning a QR code and moving on,
            what if Hack Clubbers had an{" "}
            <span className="highlight">ID and passport of their own</span>?
            Something you could pull out at every event, use to check in,
            get <span className="highlight">stamped at IRL events</span>,
            and slowly fill up as you travel through Hack Club.
          </p>
        </div>

        <div id="community" className="relative mb-72">
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            className="mx-auto h-8 w-8 text-[var(--color-pix-yellow)]"
            fill="currentColor"
            xmlns="http://www.w3.org/2000/svg"
          >
            <polygon points="3 17 4 17 4 18 3 18 3 20 1 20 1 17 2 17 2 16 3 16 3 17" />
            <polygon points="4 5 3 5 3 3 4 3 4 2 6 2 6 3 7 3 7 5 6 5 6 6 4 6 4 5" />
            <polygon points="23 17 23 20 21 20 21 18 20 18 20 17 21 17 21 16 22 16 22 17 23 17" />
            <polygon points="20 16 19 16 19 20 18 20 18 21 17 21 17 20 16 20 16 17 17 17 17 14 18 14 18 12 17 12 17 13 16 13 16 14 8 14 8 13 7 13 7 12 6 12 6 14 7 14 7 17 8 17 8 20 7 20 7 21 6 21 6 20 5 20 5 16 4 16 4 15 3 15 3 14 2 14 2 11 3 11 3 8 4 8 4 7 6 7 6 8 7 8 7 10 8 10 8 11 9 11 9 7 15 7 15 11 16 11 16 10 17 10 17 8 18 8 18 7 20 7 20 8 21 8 21 11 22 11 22 14 21 14 21 15 20 15 20 16" />
            <polygon points="18 5 17 5 17 3 18 3 18 2 20 2 20 3 21 3 21 5 20 5 20 6 18 6 18 5" />
          </svg>
          <p className="max-w-[32rem] pb-6 pt-6 font-pixel-hackers text-4xl leading-relaxed md:text-6xl">
            Community
          </p>
          <p className="max-w-[32rem] font-polysans text-l leading-relaxed">
            The heart of Embassy is our{" "}
            <a
              href={SLACK_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="highlight underline transition-colors duration-300 hover:text-[var(--color-pix-yellow)] motion-reduce:transition-none"
            >
              Slack
            </a>{" "}
            community. Share what you&apos;ve made in{" "}
            <span className="highlight font-inconsolata">#ship</span>, ask
            for help, and find people who push you to be your best.
          </p>
          <br />
          <PixelButton
            href={SLACK_URL}
            cols={6}
            count={40}
            variant="ink"
            pixelColor="var(--color-pix-ink)"
            pixelColorHover="var(--color-pix-yellow)"
          >
            join us
          </PixelButton>
        </div>

        <div className="mb-72 flex w-full max-w-2xl flex-col gap-4 md:hidden">
          <p className="photo-collage__section-label">Latest Ship</p>
          <Link
            href="/submit"
            className="photo-collage__card photo-collage__card--ships"
          >
            <ShipCard />
          </Link>
          <p className="photo-collage__section-label" style={{ marginTop: "0.5rem" }}>
            Passport
          </p>
          <Link
            href="/submit"
            className="photo-collage__card photo-collage__card--blog"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/passport.png" alt="Passport" loading="lazy" />
          </Link>
        </div>

      </section>

      <div
        data-header-dark
        className="photo-collage photo-collage--mobile relative z-[2] w-full md:hidden"
      >
        <PhotoCollageItems />
      </div>
    </main>
  );
}
