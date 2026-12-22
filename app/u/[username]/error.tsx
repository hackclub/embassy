'use client';

import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import OutdatedPage from '@/app/components/OutdatedPage';
import { Button } from '@/components/ui/button';
import { isOutdatedPage } from '@/lib/actionError';

export default function ProfileError({ error, reset }: { error: Error; reset: () => void }) {
  const outdated = isOutdatedPage(error);
  useEffect(() => {
    if (!outdated) Sentry.captureException(error);
  }, [error, outdated]);

  if (outdated) return <OutdatedPage />;
  return (
    <div className="px-4 py-16 text-center font-polysans" role="alert">
      <h1 className="font-pixel-hackers text-3xl leading-tight">Something broke on this page</h1>
      <Button onClick={reset} className="mt-8">
        Try again
      </Button>
    </div>
  );
}
