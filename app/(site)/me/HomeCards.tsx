import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import {
  MetalFinish,
  cardClass,
  guidesMetal,
  notificationMetal,
  passportMetal,
} from "./cardFinish";
import PassportLaunch from "./passport/PassportLaunch";
import ReviewNotices, { EmptyNotices } from "./ReviewNotices";
import StreakCard from "./StreakCard";
import StreakColumn from "./streak/StreakColumn";
import TtyCard from "./TtyCard";

const showTtyCard = true;

export default function HomeCards({ userId }: { userId: string }) {
  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_220px] lg:grid-rows-[auto_minmax(15rem,1fr)]">
      {showTtyCard ? (
        <TtyCard />
      ) : (
        <PassportLaunch className={`${cardClass} pr-28`}>
          <MetalFinish layers={passportMetal} />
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
            className="pointer-events-none absolute -top-2 right-4 h-[90px] w-auto rotate-6"
          />
        </PassportLaunch>
      )}

      <div className="grid min-w-0 gap-6 sm:grid-cols-[minmax(13rem,1fr)_2fr]">
        <Link href="/guides" className={cardClass}>
          <MetalFinish layers={guidesMetal} />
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
            className="pointer-events-none absolute -right-3 -top-4 h-9 w-9 dark:invert"
          />
        </Link>

        <section className={`${cardClass} flex min-h-40 min-w-0 flex-col`}>
          <MetalFinish layers={notificationMetal} />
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
            className="pointer-events-none absolute -right-3 -top-4 h-9 w-9 -scale-x-100 dark:invert"
          />
        </section>
      </div>

      <Suspense fallback={<StreakColumn stats={null} />}>
        <StreakCard userId={userId} />
      </Suspense>
    </div>
  );
}
