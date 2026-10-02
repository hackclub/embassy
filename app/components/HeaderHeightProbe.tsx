"use client";

import { useLayoutEffect } from "react";

/**
 * Publishes the fixed header's real height as `--site-header-h` on <html>.
 *
 * The header's height depends on its padding *and* on which element sets the row
 * height at each breakpoint (the 40px menu button below md, the logo above it).
 * Measured here so the clearance follows it; call sites keep a static fallback for
 * the first paint, before this runs.
 */
export default function HeaderHeightProbe() {
  useLayoutEffect(() => {
    const header = document.getElementById("site-header");
    if (!header) return;

    const apply = () => {
      const height = Math.round(header.getBoundingClientRect().height);
      if (height > 0) {
        document.documentElement.style.setProperty("--site-header-h", `${height}px`);
      }
    };

    apply();
    // Fires on padding, logo and breakpoint changes alike.
    const observer = new ResizeObserver(apply);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  return null;
}
