import Image from "next/image";
import { cn } from "@/lib/utils";
import { cardClass } from "./cardFinish";

export default function TtyCard() {
  return (
    <a
      href="https://tty.hackclub.com/?utm_source=embassy&utm_medium=banner&utm_campaign=home"
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        cardClass,
        "flex min-h-[158px] flex-col justify-center rounded-3xl bg-[#1c1c1c] px-8 py-6 font-sans text-white dark:bg-[#1c1c1c] group relative z-10",
      )}
    >
      <div className="flex items-center gap-4">
        <Image
          src="/ttyBanner/icon.png"
          alt=""
          width={160}
          height={160}
          className="h-[54px] w-[54px]"
        />
        <span className="text-[44px] leading-none font-bold tracking-tight">
          tty.
        </span>
      </div>
      <p className="mt-3 text-2xl leading-snug font-medium text-[#6f6f6f]">
        You ship a terminal app,
        <br />
        we ship you prizes.
      </p>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 hidden w-[440px] md:block"
      >
        <Image
          src="/ttyBanner/bambuA1Mini.png"
          alt=""
          width={337}
          height={440}
          className="absolute -top-[36px] right-[96px] w-[144px] transition-transform duration-150 ease-out motion-reduce:transition-none group-hover:-translate-y-6 group-hover:rotate-[3deg] group-focus-visible:-translate-y-6 group-focus-visible:rotate-[3deg]"
        />
        <Image
          src="/ttyBanner/playdate.png"
          alt=""
          width={400}
          height={387}
          className="absolute top-[2px] right-[228px] w-[136px] -rotate-[15deg] transition-transform duration-150 ease-out motion-reduce:transition-none group-hover:-translate-x-2 group-hover:-translate-y-8 group-hover:-rotate-[19deg] group-focus-visible:-translate-x-2 group-focus-visible:-translate-y-8 group-focus-visible:-rotate-[19deg]"
        />
        <Image
          src="/ttyBanner/invader.png"
          alt=""
          width={300}
          height={202}
          className="absolute top-[50px] -right-[36px] w-[142px] rotate-[8deg] transition-transform duration-150 ease-out motion-reduce:transition-none group-hover:translate-x-1.5 group-hover:-translate-y-8 group-hover:rotate-[12deg] group-focus-visible:translate-x-1.5 group-focus-visible:-translate-y-8 group-focus-visible:rotate-[12deg]"
        />
      </div>
    </a>
  );
}
