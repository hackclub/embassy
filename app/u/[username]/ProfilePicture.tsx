'use client';

import { useState } from 'react';

export default function ProfilePicture({
  url,
  letter,
  accentClass,
  small = false
}: {
  url: string | null;
  letter: string;
  accentClass: string;
  small?: boolean;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const shown = url && url !== failedUrl ? url : null;

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border-4 border-panel font-bold ${small ? '-mt-7 size-14 text-xl sm:size-16' : '-mt-12 size-24 text-4xl sm:-mt-14 sm:size-28'} ${shown ? 'bg-panel' : accentClass}`}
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
