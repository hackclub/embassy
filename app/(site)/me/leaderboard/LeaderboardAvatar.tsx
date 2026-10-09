"use client";

import { useState } from "react";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
}

/**
 * `/api/avatar` answers 404 for anything it will not proxy (an unreachable
 * host, a non-image response, an oversized body) and 307 for anything it
 * refuses. A non-null avatar URL on the user row proves neither, so the initials
 * have to be the fallback rather than an empty circle with a broken-image glyph
 * in it.
 *
 * `src` is built by the server because the route validates a revision hash
 * alongside the user id.
 */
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
        className="h-10 w-10 shrink-0 rounded-full bg-govuk-grey-1 object-cover"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-govuk-grey-1 font-inconsolata text-xs font-bold text-govuk-black"
    >
      {initials(name)}
    </span>
  );
}