"use client";

import { useEffect } from "react";
import { acquireScrollLock, releaseScrollLock } from "@/lib/scroll-lock";

export function useBodyScrollLock(locked: boolean) {
  useEffect(() => {
    if (!locked) return;
    acquireScrollLock();
    return () => releaseScrollLock();
  }, [locked]);
}
