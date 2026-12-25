'use client';

import { useState } from 'react';

export default function ProfilePicture({
  url,
  letter,
  accentClass
}: {
  url: string | null;
  letter: string;
  accentClass: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const shown = url && url !== failedUrl ? url : null;

  return (
    <div
      className={`relative -mt-12 flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-full border-4 border-panel text-4xl font-bold sm:-mt-14 sm:size-28 ${shown ? 'bg-panel' : accentClass}`}
    >
      {shown ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={shown}
          alt=""
          // it can fail before hydration, where onError never fires
          ref={(image) => {
            if (image?.complete && image.naturalWidth === 0) setFailedUrl(shown);
          }}
          onError={() => setFailedUrl(shown)}
          className="size-full rounded-full object-cover"
        />
      ) : (
        <span aria-hidden="true">{letter}</span>
      )}
    </div>
  );
}
