"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

const STORAGE_KEY = "embassy-theme";

type Theme = "light" | "dark";

function applyTheme(next: Theme, persist: boolean) {
  document.documentElement.classList.toggle("dark", next === "dark");
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Private browsing etc: the class still flips for this visit.
    }
  }
}

/**
 * Floating light/dark toggle for the landing page (`/`).
 *
 * The pre-paint script in app/layout.tsx already sets `.dark` on <html>
 * before first paint (stored override, else the OS preference), so this only
 * reads the resolved state on mount and flips it on press. While the user has
 * never picked an override it also follows live OS changes.
 */
export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    // Settle state after first paint to keep set-state-in-effect happy; the
    // pre-paint script already applied the right class, this only reads it.
    const raf = requestAnimationFrame(() => {
      setTheme(
        document.documentElement.classList.contains("dark") ? "dark" : "light",
      );
    });
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(STORAGE_KEY);
    } catch {
      stored = null;
    }
    if (stored === "light" || stored === "dark") {
      return () => cancelAnimationFrame(raf);
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (event: MediaQueryListEvent) => {
      const next: Theme = event.matches ? "dark" : "light";
      applyTheme(next, false);
      setTheme(next);
    };
    mq.addEventListener("change", onChange);
    return () => {
      cancelAnimationFrame(raf);
      mq.removeEventListener("change", onChange);
    };
  }, []);

  // Same box as the button so mount never shifts layout; the pre-paint script
  // means the correct theme is already applied underneath it.
  if (theme === null) {
    return <span className="embassy-theme-toggle" aria-hidden="true" />;
  }

  const dark = theme === "dark";
  return (
    <button
      type="button"
      className="embassy-theme-toggle"
      aria-pressed={dark}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      title={dark ? "Switch to light mode" : "Switch to dark mode"}
      onClick={() => {
        const next: Theme = dark ? "light" : "dark";
        applyTheme(next, true);
        setTheme(next);
      }}
    >
      {dark ? (
        <Sun className="size-5" aria-hidden="true" />
      ) : (
        <Moon className="size-5" aria-hidden="true" />
      )}
    </button>
  );
}
