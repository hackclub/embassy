"use client";

import { useEffect } from "react";
import {
  applyTheme,
  DARK_MEDIA_QUERY,
  resolveTheme,
  THEME_STORAGE_KEY,
} from "@/components/theme/ThemeToggle";

// next renders a 404 on the client, where the inline theme script never runs
export default function ApplyTheme() {
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    } catch {}
    applyTheme(resolveTheme(stored, window.matchMedia(DARK_MEDIA_QUERY).matches));
  }, []);
  return null;
}
