import Image from "next/image";
import Link from "next/link";
import MeBackdrop from "@/app/(site)/me/skin/MeBackdrop";
import { slickFocusClass } from "@/app/(site)/me/cardFinish";

export default function PublicShell({
  children,
  wide = false,
}: {
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <main id="main-content" className="flex flex-1 flex-col">
      <MeBackdrop className="flex-1 px-4 py-6 font-polysans text-govuk-black sm:py-10 dark:text-white">
        <div
          className={`mx-auto flex w-full flex-col gap-6 ${wide ? "max-w-6xl" : "max-w-3xl"}`}
        >
          <Link
            href="/"
            prefetch={false}
            aria-label="Home"
            className={`inline-flex items-center self-start transition-opacity hover:opacity-70 ${slickFocusClass}`}
          >
            <Image
              src="/embassy-logo.png"
              unoptimized
              alt="Embassy"
              width={1510}
              height={590}
              priority
              className="h-[4.5rem] w-auto"
            />
          </Link>
          {children}
          <footer className="border-t border-black/10 pt-4 text-sm text-govuk-text-muted dark:border-white/10">
            New here? Embassy is a Hack Club program where you ship a project and earn a real
            Hack Club Passport or ID.{" "}
            <Link href="/" prefetch={false} className={`whitespace-nowrap underline underline-offset-4 ${slickFocusClass}`}>
              Make your own
            </Link>
          </footer>
        </div>
      </MeBackdrop>
    </main>
  );
}
