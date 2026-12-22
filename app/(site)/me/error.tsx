"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import OutdatedPage from "@/app/components/OutdatedPage";
import { isOutdatedPage } from "@/lib/actionError";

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

  if (isOutdatedPage(error)) return <OutdatedPage />;

  return (
    <div className="py-16 text-center" role="alert">
      <h1 className="font-pixel-hackers noselect text-3xl leading-tight text-govuk-black">
        Something broke on this page
      </h1>
      <p className="mx-auto mt-4 max-w-md text-govuk-text-muted">
        Your projects and submissions are safe, this is a display problem, not a
        lost submission. Try again, and if it keeps happening the project may
        have been submitted without confirmation.
      </p>
      <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
        <Button
          onClick={reset}
          className="bg-govuk-green text-govuk-white hover:bg-govuk-green-dark"
        >
          Try again
        </Button>
        <Button
          render={<a href="/me" />}
          variant="outline"
          className="border-govuk-black text-govuk-black hover:bg-govuk-grey-1"
        >
          Back to my projects
        </Button>
      </div>
      {error.digest && (
        <p className="mt-8 font-inconsolata text-xs text-govuk-text-muted">
          Reference: {error.digest}
        </p>
      )}
    </div>
  );
}
