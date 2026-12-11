"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  beatsPerMinute,
  createWrappedSong,
  type SongIntensity,
  type WrappedSong
} from "./wrappedSong";

type BeatListener = (beat: number) => void;
type BeatSubscribe = (listener: BeatListener) => () => void;

export const BeatContext = createContext<BeatSubscribe>(() => () => undefined);

export function useBeatCount(enabled: boolean): number {
  const subscribe = useContext(BeatContext);
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    return subscribe((beat) => setCount(beat + 1));
  }, [enabled, subscribe]);
  return enabled ? count : 0;
}

export function useSong() {
  const songRef = useRef<WrappedSong | null>(null);
  const listenersRef = useRef(new Set<BeatListener>());
  const fallbackRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedRef = useRef(false);
  const mutedRef = useRef(false);
  const [muted, setMuted] = useState(false);

  const subscribeBeat = useCallback<BeatSubscribe>((listener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const emit = useCallback((beat: number) => {
    for (const listener of listenersRef.current) listener(beat);
  }, []);

  const begin = useCallback(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    if (typeof window.AudioContext === "function") {
      try {
        const song = createWrappedSong();
        song.onBeat(emit);
        song.start();
        songRef.current = song;
        return;
      } catch {
        songRef.current = null;
      }
    }
    // no audio: keep the visuals on tempo anyway
    let beat = 0;
    fallbackRef.current = setInterval(() => {
      emit(beat);
      beat += 1;
    }, 60000 / beatsPerMinute);
  }, [emit]);

  const toggleMute = useCallback(() => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    songRef.current?.setMuted(next);
  }, []);

  const setIntensity = useCallback((intensity: SongIntensity) => {
    songRef.current?.setIntensity(intensity);
  }, []);

  useEffect(
    () => () => {
      songRef.current?.stop();
      songRef.current = null;
      if (fallbackRef.current) clearInterval(fallbackRef.current);
      fallbackRef.current = null;
      startedRef.current = false;
    },
    []
  );

  return { begin, muted, toggleMute, setIntensity, subscribeBeat };
}
