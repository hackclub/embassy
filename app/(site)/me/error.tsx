"use client";

import { useEffect } from "react";
import PixelButton from "./skin/PixelButton";

/**
 * Submission runs through Hackatime and Ari, so /me can fail for reasons that
 * have nothing to do with the maker. Without this boundary a thrown render
 * drops them on Next's default page with no way back to their project — the
 * worst possible outcome right after they tried to submit.
 */
export default function MeError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // eslint-disable-next-line no-console
    console.error("[me] render failed", error);
  }, [error]);

  return (
    <div className="py-16 text-center" role="alert">
      <h1 className="font-pixel-hackers noselect text-3xl leading-tight text-black">
        Something broke on this page
      </h1>
      <p className="mx-auto mt-4 max-w-md text-pix-ink/70">
        Your projects and submissions are safe — this is a display problem, not a
        lost submission. Try again, and if it keeps happening the project may
        have been submitted without confirmation.
      </p>
      <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
        <PixelButton onClick={reset}>Try again</PixelButton>
        <PixelButton href="/me">Back to my projects</PixelButton>
      </div>
      {error.digest && (
        <p className="mt-8 font-inconsolata text-xs text-pix-ink/40">
          Reference: {error.digest}
        </p>
      )}
    </div>
  );
}
