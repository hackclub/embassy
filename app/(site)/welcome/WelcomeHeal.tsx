"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SessionProvider, useSession } from "next-auth/react";

/**
 * Recovery screen for a stale session cookie: the answer is already stored,
 * but the cookie still says unanswered, so the proxy keeps bouncing here.
 * Heal the cookie with a data-carrying update (a bare update() only
 * re-fetches the stale session), then continue. Rendered by /welcome when
 * the row is already set.
 */
function Heal({ source, next }: { source: string; next: string }) {
  const { update } = useSession();
  const router = useRouter();
  const done = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (done.current) return;
    done.current = true;
    // Navigate only on success. The whole premise of this screen is that the
    // database row is already set and only the cookie is stale, so `next` is
    // gated by proxy.ts on a refreshed session. If update() fails, navigating
    // anyway lands back here via that same gate -- an unbounded redirect loop
    // with no backoff and no error shown.
    update({ discoverySource: source })
      .then(() => router.replace(next))
      .catch(() => setFailed(true));
  }, [update, router, source, next]);

  if (failed) {
    return (
      <main className="mx-auto flex min-h-[70vh] w-full max-w-xl flex-col justify-center px-6 py-16">
        <p className="font-inconsolata text-sm font-bold uppercase tracking-[0.2em] text-pix-purple">
          One quick question
        </p>
        <h1 className="mt-2 font-pixel-hackers text-4xl leading-none text-black sm:text-5xl">
          Still signing you in
        </h1>
        <p className="mt-3 text-sm text-black/60">
          Your answer is saved, but we couldn&apos;t refresh your session
          {attempt > 0 ? ` (attempt ${attempt + 1})` : ""}. This is usually a
          brief network problem.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="rounded border-2 border-black bg-black px-4 py-2 font-inconsolata text-sm text-white"
            onClick={() => {
              done.current = false;
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </button>
          <a
            href="/logout"
            className="font-inconsolata text-sm text-black underline"
          >
            Sign out and start over
          </a>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-[70vh] w-full max-w-xl flex-col justify-center px-6 py-16">
      <p className="font-inconsolata text-sm font-bold uppercase tracking-[0.2em] text-pix-purple">
        One quick question
      </p>
      <h1 className="mt-2 font-pixel-hackers text-4xl leading-none text-black sm:text-5xl">
        Signing you in
      </h1>
      <p className="mt-3 text-sm text-black/60">
        Your answer is saved, refreshing your session…
      </p>
    </main>
  );
}

export default function WelcomeHeal({ source, next }: { source: string; next: string }) {
  return (
    <SessionProvider>
      <Heal source={source} next={next} />
    </SessionProvider>
  );
}
