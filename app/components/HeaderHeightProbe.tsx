"use client";

import { useLayoutEffect } from "react";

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
