"use client";

import { useEffect } from "react";
import {
  applyTheme,
  resolveTheme,
  DARK_MEDIA_QUERY,
  THEME_STORAGE_KEY,
} from "@/components/theme/ThemeToggle";

function storedTheme(): string | null {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    return null;
  }
}

function currentTheme() {
  return resolveTheme(storedTheme(), window.matchMedia(DARK_MEDIA_QUERY).matches);
}

export default function LandingLightTheme() {
  useEffect(() => {
    const root = document.documentElement;
    const keepLight = () => {
      if (root.classList.contains("dark")) applyTheme("light");
    };
    keepLight();
    const observer = new MutationObserver(keepLight);
    observer.observe(root, { attributes: true, attributeFilter: ["class", "style"] });
    return () => {
      observer.disconnect();
      try {
        applyTheme(currentTheme());
      } catch {
        // The stored preference is best-effort on the way out.
      }
    };
  }, []);
  return null;
}
