import Image from "next/image";
import IntentLink from "@/app/components/IntentLink";
import { Suspense } from "react";
import { cardClass } from "./cardFinish";
import PixelFinish from "./home/PixelFinish";
import styles from "./home/homeCards.module.css";
import PassportLaunch from "./passport/PassportLaunch";
import ReviewNotices, { EmptyNotices } from "./ReviewNotices";
import StreakCard from "./StreakCard";
import StreakColumn from "./streak/StreakColumn";
import TtyCard from "./TtyCard";

const showTtyCard = false;

// light with a dark edge, because the icons hang half over the page
const edge =
  "drop-shadow(1px 0 var(--homeCard)) drop-shadow(-1px 0 var(--homeCard)) drop-shadow(0 1px var(--homeCard)) drop-shadow(0 -1px var(--homeCard))";
const iconStyle = { filter: `invert(0.93) ${edge} ${edge}` };

export default function HomeCards({ userId }: { userId: string }) {
  return (
    // the cards are dark in both themes, so everything on them uses its dark look
    <div className={`dark ${styles.cards} mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_220px] lg:grid-rows-[auto_minmax(15rem,1fr)]`}>
      {showTtyCard ? (
        <TtyCard />
      ) : (
        <PassportLaunch className={`${cardClass} pr-28`}>
          <PixelFinish field="rays" />
          <h2 className="font-pixel-hackers text-xl leading-tight">
            Wondering how to get your passport?
          </h2>
          <p className="mt-2 text-sm">
            click on me for a thorough guide on how to get your passport and
            what the passport does (and tastes) exactly!
          </p>
          <Image
            src="/afd.png"
            alt=""
            width={90}
            height={90}
            className="pointer-events-none absolute right-4 top-1/2 h-[90px] w-auto -translate-y-1/2 rotate-6"
          />
        </PassportLaunch>
      )}

      <div className="grid min-w-0 gap-6 sm:grid-cols-[minmax(13rem,1fr)_2fr]">
        <IntentLink href="/guides" className={cardClass}>
          <PixelFinish field="rings" />
          <h2 className="font-pixel-hackers text-xl leading-tight">Guides</h2>
          <p className="mt-2 text-sm">
            first time making a project? no worries, check out the guides made
            to help beginners, hit us on slack for more help
          </p>
          <Image
            src="/info-circle-solid.svg"
            alt=""
            width={36}
            height={36}
            className="pointer-events-none absolute -right-3 -top-4 h-9 w-9"
            style={iconStyle}
          />
        </IntentLink>

        <section className={`${cardClass} flex min-h-40 min-w-0 flex-col`}>
          <PixelFinish field="echo" />
          <h2 className="font-pixel-hackers text-xl leading-tight">
            Notification
          </h2>
          <p className="text-sm">what the reviewers said</p>
          <Suspense fallback={<EmptyNotices label="loading…" />}>
            <ReviewNotices userId={userId} />
          </Suspense>
          <Image
            src="/bullhorn-solid.svg"
            alt=""
            width={36}
            height={36}
            className="pointer-events-none absolute -right-3 -top-4 h-9 w-9 -scale-x-100"
            style={iconStyle}
          />
        </section>
      </div>

      <Suspense fallback={<StreakColumn stats={null} />}>
        <StreakCard userId={userId} />
      </Suspense>
    </div>
  );
}
