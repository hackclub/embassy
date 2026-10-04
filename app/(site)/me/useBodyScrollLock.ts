"use client";

import { useEffect } from "react";
import { acquireScrollLock, releaseScrollLock } from "@/lib/scroll-lock";

/**
 * React binding for the shared, reference-counted body scroll lock.
 * See `lib/scroll-lock.ts` for why the count exists.
 */
export function useBodyScrollLock(locked: boolean) {
  useEffect(() => {
    if (!locked) return;
    acquireScrollLock();
    return () => releaseScrollLock();
  }, [locked]);
}