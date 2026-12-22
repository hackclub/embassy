'use client';

import { useState } from 'react';

export default function ProjectPicture({ url, name }: { url: string | null; name: string }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return (
      <span
        aria-hidden="true"
        className="flex size-full items-center justify-center bg-black/[0.05] text-5xl font-bold text-black/30 dark:bg-white/[0.06] dark:text-white/30"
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
      className="size-full object-cover"
    />
  );
}
