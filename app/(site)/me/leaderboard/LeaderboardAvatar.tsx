"use client";

import { useState } from "react";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");
}

export default function LeaderboardAvatar({
  name,
  src,
}: {
  name: string;
  src: string | null;
}) {
  const [failed, setFailed] = useState(false);

  if (src && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        width={40}
        height={40}
        decoding="async"
        onError={() => setFailed(true)}
        className="h-10 w-10 shrink-0 rounded-full bg-black/[0.06] dark:bg-white/10 object-cover"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/10 text-xs font-medium text-govuk-black dark:text-white"
    >
      {initials(name)}
    </span>
  );
}
