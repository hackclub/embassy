"use client";

import {
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "@/components/ui/button";

export type Theme = "light" | "dark";
export type ThemePreference = Theme | "system";

export const THEME_STORAGE_KEY = "embassy-theme";

export const DARK_MEDIA_QUERY = "(prefers-color-scheme: dark)";

export function resolveTheme(stored: string | null, prefersDark: boolean): Theme {
  if (stored === "dark" || stored === "light") return stored;
  return prefersDark ? "dark" : "light";
}

export function readPreference(stored: string | null): ThemePreference {
  return stored === "dark" || stored === "light" ? stored : "system";
}

export const THEME_INIT_SCRIPT = `(function(){try{var s=window.localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});var d=s==="dark"||(s!=="light"&&window.matchMedia(${JSON.stringify(DARK_MEDIA_QUERY)}).matches);var e=document.documentElement;e.classList.toggle("dark",d);e.style.colorScheme=d?"dark":"light";}catch(_){}})();`;

const STORE_WRITE_FAILED =
  "The theme could not be saved, so it resets when you reload.";

function storedTheme(): string | null {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    return null;
  }
}

function prefersDark(): boolean {
  return window.matchMedia(DARK_MEDIA_QUERY).matches;
}

export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
}

const preferenceListeners = new Set<() => void>();

function notifyPreference(): void {
  for (const listener of preferenceListeners) listener();
}

function subscribePreference(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  preferenceListeners.add(onStoreChange);
  const media = window.matchMedia(DARK_MEDIA_QUERY);
  media.addEventListener("change", onStoreChange);
  const onStorage = () => onStoreChange();
  window.addEventListener("storage", onStorage);
  return () => {
    preferenceListeners.delete(onStoreChange);
    media.removeEventListener("change", onStoreChange);
    window.removeEventListener("storage", onStorage);
  };
}

function readPreferenceSnapshot(): ThemePreference {
  return readPreference(storedTheme());
}

export function setThemePreference(next: ThemePreference): boolean {
  let saved = true;
  try {
    if (next === "system") window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    saved = false;
  }
  applyTheme(resolveTheme(storedTheme(), prefersDark()));
  notifyPreference();
  return saved;
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(
    subscribePreference,
    readPreferenceSnapshot,
    () => "system" as const,
  );
}

function SunIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-4 dark:hidden"
      fill="none"
      height={16}
      viewBox="0 0 24 24"
      width={16}
      xmlns="http://www.w3.org/2000/svg"
    >
      <circle cx="12" cy="12" r="4.5" stroke="currentColor" strokeWidth="1.75" />
      <g stroke="currentColor" strokeLinecap="round" strokeWidth="1.75">
        <path d="M12 2.5v2.25" />
        <path d="M12 19.25v2.25" />
        <path d="M2.5 12h2.25" />
        <path d="M19.25 12h2.25" />
        <path d="M5.28 5.28l1.6 1.6" />
        <path d="M17.12 17.12l1.6 1.6" />
        <path d="M18.72 5.28l-1.6 1.6" />
        <path d="M6.88 17.12l-1.6 1.6" />
      </g>
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg
      aria-hidden="true"
      className="hidden size-4 dark:block"
      fill="none"
      height={16}
      viewBox="0 0 24 24"
      width={16}
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M20.5 14.6A8.5 8.5 0 0 1 9.4 3.5a8.5 8.5 0 1 0 11.1 11.1Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.75"
      />
    </svg>
  );
}

export default function ThemeToggle() {
  const [announcement, setAnnouncement] = useState("");

  const preference = useThemePreference();

  useEffect(() => {
    const media = window.matchMedia(DARK_MEDIA_QUERY);
    const apply = () => {
      applyTheme(resolveTheme(storedTheme(), media.matches));
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  const cycle = useCallback(() => {
    const current = readPreference(storedTheme());
    const next: ThemePreference =
      current === "system" ? "light" : current === "light" ? "dark" : "system";
    setAnnouncement(setThemePreference(next) ? "" : STORE_WRITE_FAILED);
  }, []);

  const label =
    preference === "system" ? "Theme: system" : `Theme: ${preference}`;

  return (
    <>
      <Button
        aria-label={`${label}. Activate to change.`}
        className="focus-visible:shadow-[0_0_0_2px_var(--govuk-black)] focus-visible:[--tw-ring-shadow:none] focus-visible:outline-[length:3px] focus-visible:outline-[color:var(--govuk-focus)] focus-visible:outline-offset-2 focus-visible:outline-solid motion-reduce:transition-none"
        nativeButton
        onClick={cycle}
        render={<button />}
        size="touch"
        type="button"
        variant="outline"
      >
        <SunIcon />
        <MoonIcon />
        <span>{label}</span>
      </Button>
      <span aria-live="polite" className="sr-only" role="status">
        {announcement}
      </span>
    </>
  );
}
