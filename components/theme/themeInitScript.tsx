"use client";

import { THEME_INIT_SCRIPT } from "./ThemeToggle";

// the server copy runs before paint; a client-built copy would never run, so mark
// it as a data block there instead of tripping react's script-tag warning
export default function ThemeInitScript({ nonce }: { nonce?: string }) {
  return (
    <script
      suppressHydrationWarning
      nonce={nonce}
      type={typeof window === "undefined" ? undefined : "application/json"}
      dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }}
    />
  );
}
