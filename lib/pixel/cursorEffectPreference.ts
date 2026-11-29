"use client";

import { useSyncExternalStore } from "react";

export const cursorEffectStorageKey = "embassy-cursor-effect";

const changeEventName = "embassy-cursor-effect-change";

export function parseCursorEffectPreference(stored: string | null): boolean {
  return stored !== "off";
}

export function readCursorEffectEnabled(): boolean {
  try {
    return parseCursorEffectPreference(
      window.localStorage.getItem(cursorEffectStorageKey)
    );
  } catch {
    return true;
  }
}

export function setCursorEffectEnabled(enabled: boolean): void {
  try {
    if (enabled) window.localStorage.removeItem(cursorEffectStorageKey);
    else window.localStorage.setItem(cursorEffectStorageKey, "off");
  } catch {
    // storage unavailable, the event below still applies it for this page view
  }
  window.dispatchEvent(new Event(changeEventName));
}

export function subscribeCursorEffect(onChange: () => void): () => void {
  window.addEventListener(changeEventName, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(changeEventName, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useCursorEffectEnabled(): boolean {
  return useSyncExternalStore(
    subscribeCursorEffect,
    readCursorEffectEnabled,
    () => true
  );
}
