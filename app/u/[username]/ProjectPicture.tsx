'use client';

import { useState } from 'react';

export default function ProjectPicture({
  url,
  name,
  whole = false
}: {
  url: string | null;
  name: string;
  whole?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return (
      <span
        aria-hidden="true"
        className={`flex w-full items-center justify-center bg-black/[0.05] text-5xl font-bold text-black/30 dark:bg-white/[0.06] dark:text-white/30 ${whole ? 'aspect-[16/10]' : 'h-full'}`}
      >
        {name.charAt(0).toUpperCase()}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      // a picture that failed before hydration never fires onError
      ref={(image) => {
        if (image?.complete && image.naturalWidth === 0) setFailed(true);
      }}
      src={url}
      alt=""
      onError={() => setFailed(true)}
      className={whole ? 'max-h-[34rem] w-full object-contain' : 'size-full object-cover'}
    />
  );
}
