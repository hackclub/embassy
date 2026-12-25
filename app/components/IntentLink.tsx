"use client";

import Link from "next/link";
import { useState } from "react";

// next's default prefetches every link in view, which renders each page on the server
export default function IntentLink({
  onPointerEnter,
  onFocus,
  ...props
}: Omit<React.ComponentProps<typeof Link>, "prefetch">) {
  const [intent, setIntent] = useState(false);
  return (
    <Link
      {...props}
      prefetch={intent ? null : false}
      onPointerEnter={(event) => {
        setIntent(true);
        onPointerEnter?.(event);
      }}
      onFocus={(event) => {
        setIntent(true);
        onFocus?.(event);
      }}
    />
  );
}
