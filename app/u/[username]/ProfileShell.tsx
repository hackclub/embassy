import Image from 'next/image';
import Link from 'next/link';
import { slickFocusClass } from '@/app/(site)/me/cardFinish';

// the public shell without its height or pattern, so a whole profile fits one screen
export default function ProfileShell({
  children,
  actions
}: {
  children: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <main id="main-content" className="flex flex-1 flex-col">
      <div className="flex-1 bg-shell px-3 py-3 font-polysans text-govuk-black sm:px-4 dark:text-white">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
          <div className="flex min-h-11 flex-wrap items-center justify-between gap-2">
            <Link
              href="/"
              prefetch={false}
              aria-label="Home"
              className={`hover:opacity-70 ${slickFocusClass}`}
            >
              <Image
                src="/embassy-logo.png"
                unoptimized
                alt="Embassy"
                width={1510}
                height={590}
                priority
                className="h-11 w-auto"
              />
            </Link>
            {actions}
          </div>
          {children}
          <footer className="text-sm text-govuk-text-muted">
            Embassy is a Hack Club program where you ship projects for real rewards.
            {actions ? null : (
              <>
                {' '}
                <Link
                  href="/"
                  prefetch={false}
                  className={`underline underline-offset-4 ${slickFocusClass}`}
                >
                  Make your own
                </Link>
              </>
            )}
          </footer>
        </div>
      </div>
    </main>
  );
}
